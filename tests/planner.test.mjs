import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32 as nativeCRC } from 'node:zlib';
import { archive, crc32 } from '../web/archive.js';
import { local, serviceRuns, shift, timetableSeconds, wallTimes, zero } from '../web/clock.js';
import { demo } from '../web/demo.js';
import { readCSV, readTimetable, readZip } from '../web/timetable.js';
import { createNetwork, indexPlaces, search, connection } from '../web/places.js';
import { plan } from '../web/planner.js';
import { laterQuery, timing } from '../web/changes.js';
import { fixture, zip } from './fixture.mjs';
import { listen } from '../server.mjs';

const date = '2026-12-14';
const regular = { date, time: '07:00', from: 0, to: 1, changes: 2, minutes: 3 };
const parsed = (tables = fixture(), id = 'region') => readTimetable(id, (name) => tables[name] || null);
const single = async (options) => createNetwork([await parsed(fixture(options))]);
const pair = async () => createNetwork([await parsed(), await parsed(fixture({ city: true }), 'city')]);
const identify = (n, title) => n.view.places.find((p) => p.title === title).id;
const run = (n, q = {}) => plan(n, { ...regular, ...q }).journeys;
const lines = (j) => j.legs.map((l) => l.line.code);

test('CSV accepts a BOM, comma in a name, escaped quotes and embedded line breaks', () => {
  const rows = [];
  readCSV('\uFEFFid,name\r\n1,"A, ""B""\nC"\r\n2,plain\r\n', ['name'], 2, (r, c) => rows.push(r[c.name]));
  assert.deepEqual(rows, ['A, "B"\nC', 'plain']);
  assert.throws(() => readCSV('name\n"unclosed', [], 1, () => {}));
  assert.throws(() => readCSV('id,name\none', [], 2, () => {}));
  assert.throws(() => readCSV('name\n1\n2', [], 1, () => {}));
});

test('read deflated and stored timetable ZIP entries and reject bad lengths or CRC', async () => {
  const data = fixture();
  for (const store of [false, true]) {
    const bytes = zip(data, { store });
    assert.equal(crc32(bytes), nativeCRC(bytes));
    const feed = await readZip('region', bytes);
    assert.equal(feed.counts.trips, 4);
    assert.equal(feed.calls.count, 8);
    const damaged = Buffer.from(bytes);
    const directory = damaged.readUInt32LE(damaged.length - 6);
    damaged[directory + 16] ^= 1;
    await assert.rejects(archive(damaged)('agency'), /checksum/);
    damaged.writeUInt32LE(99999999, directory + 24);
    assert.throws(() => archive(damaged), /entry/);
    assert.throws(() => archive(bytes.subarray(0, -1)), /zip/);
  }
});

test('unknown restrictions, time zones, event order and malformed references fail closed', async () => {
  const data = fixture();
  await assert.rejects(
    parsed({ ...data, agency: data.agency.replace('Europe/Bratislava', 'UTC') }),
    /timezone/
  );
  await assert.rejects(
    parsed({ ...data, stop_times: data.stop_times.replace('07:30:00', '06:30:00') }),
    /order/
  );
  await assert.rejects(
    parsed({ ...data, stop_times: data.stop_times.replace('first,a', 'missing,a') }),
    /reference/
  );
  await assert.rejects(parsed({ ...data, frequencies: 'trip_id\nfirst\n' }), /frequencies/);
  await assert.rejects(single({ transfers: [['b', 'b', 'first', 'second', 3]] }), /unsupported-transfer/);
});

test('GTFS time, civil day and DST boundaries are interpreted in Bratislava', () => {
  assert.equal(timetableSeconds('7:01:15'), 25275);
  assert.equal(timetableSeconds('25:42:00'), 92520);
  for (const invalid of ['7:2:1', '48:00:00', '11:62:00', '11:4a:30'])
    assert.throws(() => timetableSeconds(invalid));
  assert.equal(shift('2026-12-31', 1), '2027-01-01');
  assert.equal(local(zero(date) + 86400).date, '2026-12-15');
  assert.deepEqual(wallTimes('2027-03-28', '02:35'), []);
  const repeated = wallTimes('2026-10-25', '02:35');
  assert.equal(repeated.length, 2);
  assert.equal(repeated[1] - repeated[0], 3600);
  assert.equal(zero('2027-03-28'), Date.parse('2027-03-27T22:00Z') / 1000);
  assert.equal(zero('2026-10-25'), Date.parse('2026-10-24T23:00Z') / 1000);
});

test('calendar exceptions override weekdays and can define a service without calendar.txt', async () => {
  const opts = {
    calendar: [['all', 1, 1, 1, 1, 1, 0, 0, '20261201', '20261231']],
    exceptions: [
      ['all', '20261214', 2],
      ['all', '20261213', 1],
    ],
  };
  const network = await single(opts);
  const service = network.feeds[0].services[0];
  assert.equal(serviceRuns(service, date), false);
  assert.equal(serviceRuns(service, '2026-12-13'), true);
  assert.equal(run(network, { date: '2026-12-13' })[0].legs[0].line.code, 'R1');
  assert.equal(run(network).length, 0);
  const tables = fixture(opts);
  const lone = await parsed({ ...tables, calendar: null });
  assert.deepEqual(lone.dates, ['2026-12-13']);
});

test('matching crosses agency IDs and keeps the two interchange platform codes', async () => {
  const n = await pair();
  const to = identify(n, 'Bratislava, Most SNP');
  const p = n.view.places.find((p) => p.title === 'Bratislava, Patrónka');
  assert.deepEqual(p.sources, ['region', 'city']);
  const index = indexPlaces(n.view.places);
  for (const query of ['patronka', 'BA Patronka', 'Patrónka']) assert.equal(search(index, query)[0].id, p.id);
  assert.equal(search(index, 'Nivy')[0].title, 'Bratislava, Autobusová stanica');
  assert.equal(search(index, 'Bratislava AS')[0].title, 'Bratislava, Autobusová stanica');
  assert.equal(search(index, '& <x-no-match> "').length, 0);
  const first = run(n, { to })[0];
  assert.deepEqual(lines(first), ['R1', 'T2']);
  assert.deepEqual(
    first.legs.map((l) => l.stops[0].platform),
    ['A', 'C']
  );
  assert.equal(first.legs[0].stops.at(-1).platform, 'B');
  assert.equal(first.legs[1].change.metres, 0);
});

test('a later but faster connection can win and a longer buffer changes the winner', async () => {
  const n = await pair(),
    to = identify(n, 'Bratislava, Most SNP');
  const j = run(n, { to })[0];
  assert.deepEqual(lines(j), ['R1', 'T2']);
  assert.equal(j.arrival, Date.parse('2026-12-14T06:47:45Z') / 1000);
  assert.equal(j.changes, 1);
  assert.deepEqual(lines(run(n, { to, minutes: 8 })[0]), ['R1', 'T3']);
  assert.equal(run(n, { to, changes: 0 }).length, 0);
});

test('previous service day and following day are searched across midnight', async () => {
  const n = await pair(),
    to = identify(n, 'Bratislava, Most SNP');
  const night = run(n, { to, time: '00:02' })[0];
  assert.deepEqual(lines(night), ['RN', 'T3']);
  assert.equal(night.legs[0].day, '2026-12-13');
  assert.equal(local(night.arrival).date, date);
  const prior = run(n, { to, time: '23:55' })[0];
  assert.equal(local(prior.arrival).date, '2026-12-15');
  assert.equal(local(prior.arrival).time, '00:54');
});

test('the last overnight departure extends search without extending the service calendar', async () => {
  const n = await pair(),
    to = identify(n, 'Bratislava, Most SNP');
  assert.equal(n.view.dates.at(-1), '2027-03-31');
  assert.equal(n.view.lastSearchDate, '2027-04-01');
  assert.deepEqual(n.view.feeds.map((f) => local(f.overnightUntil).time), ['00:10', '00:40']);
  const trip = run(n, { to, date: '2027-04-01', time: '00:01' })[0];
  assert.deepEqual(lines(trip), ['RN', 'T3']);
  assert.equal(trip.legs[0].day, '2027-03-31');
  assert.equal(local(trip.arrival).date, '2027-04-01');
  const cancelled = await single({ exceptions: [['all', '20270331', 2]] });
  assert.equal(cancelled.view.dates.at(-1), '2027-03-30');
  assert.equal(cancelled.view.lastSearchDate, '2027-03-31');
});

test('the last boarding date excludes arrivals and restricted pickups and respects DST', async () => {
  const calls = [
    ['a', '23:57:00'],
    ['m', '24:05:00', 1],
    ['s', '24:10:00', 2],
    ['b', '24:19:00'],
  ];
  const network = await single({ trips: [['late', 'R', 'all', calls]] });
  assert.equal(network.view.feeds[0].overnightUntil, null);
  assert.equal(network.view.lastSearchDate, '2027-03-31');
  const spring = await single({
    start: '20260328',
    end: '20260328',
    trips: [['long', 'N', 'all', [['a', '47:10:00', 3], ['b', '47:30:00']]]],
  });
  assert.equal(spring.view.lastSearchDate, '2026-03-30');
  assert.equal(local(spring.view.feeds[0].overnightUntil).time, '00:10');
  assert.deepEqual(lines(run(spring, { date: '2026-03-30', time: '00:10' })[0]), ['N']);
});

test('autumn windows advance exactly six elapsed hours, manual ambiguous inputs choose the first', async () => {
  const net = createNetwork([await demo('2026-10-25')]);
  const q = { ...regular, to: 8, date: '2026-10-25', time: '02:01' };
  const [first, second] = wallTimes(q.date, q.time);
  const previous = plan(net, { ...q, date: '2026-10-24', time: '21:01' });
  assert.equal(previous.firstEnd, second);
  assert.equal(plan(net, q).start, first);
  assert.equal(plan(net, { ...q, instant: previous.start }).start, first);
  const next = plan(net, { ...q, instant: previous.firstEnd });
  assert.equal(next.start - previous.start, 21600);
  assert.equal(next.start, second);
  assert.equal(next.repeatedHour, true);
  assert.equal(next.firstEnd, wallTimes(q.date, '08:01')[0]);
  assert.equal(local(next.journeys[0].departure).time, '02:06');
  assert.equal(next.journeys[0].departure - next.start, 300);
});

test('an explicit through service changes line without consuming a transfer', async () => {
  const trips = [
    [
      'leg1',
      'ONE',
      'all',
      [
        ['a', '07:10:00'],
        ['b', '07:20:00'],
      ],
    ],
    [
      'leg2',
      'TWO',
      'all',
      [
        ['b', '07:21:00'],
        ['m', '08:02:00'],
      ],
    ],
  ];
  const separate = await single({ trips });
  const n = await single({ trips, transfers: [['b', 'b', 'leg1', 'leg2', 4]] });
  assert.equal(run(separate, { to: 2 }).length, 0);
  const j = run(n, { to: 2, changes: 0, minutes: 15 })[0];
  assert.deepEqual(lines(j), ['ONE', 'TWO']);
  assert.equal(j.changes, 0);
  assert.equal(j.legs[1].change.through, true);
});

test('a trip-specific recommendation can join differently named stops without waiving walking time', async () => {
  const stops = [
    ['a', 'First', 48.1, 17.1, 'A'],
    ['b', 'Central', 48.2, 17.2, 'B'],
    ['c', 'Square', 48.201, 17.2, 'C'],
    ['d', 'Last', 48.3, 17.3, 'D'],
  ];
  const trips = [
    [
      'e',
      'E',
      'all',
      [
        ['a', '07:02:00'],
        ['b', '07:20:00'],
      ],
    ],
    [
      'f',
      'F',
      'all',
      [
        ['c', '07:26:00'],
        ['d', '07:40:00'],
      ],
    ],
  ];
  const n = await single({ stops, trips, transfers: [['b', 'c', 'e', 'f', 0]] });
  assert.equal(run(n, { to: 3, minutes: 3 })[0].legs[1].change.walk, 3);
  assert.equal(run(n, { to: 3, minutes: 4 }).length, 0);
  assert.equal(run(await single({ stops, trips }), { to: 3 }).length, 0);
  assert.equal(
    connection({ name: 'Bratislava, AS', lat: 48, lon: 17 }, { name: 'Autobusová stanica', lat: 48, lon: 17 })
      .walk,
    3
  );
});

test('pickup and drop-off prohibited or phone-only calls are skipped, driver request calls remain', async () => {
  for (const category of [0, 1, 2, 3]) {
    for (const pickup of [false, true]) {
      const trips = [
        [
          'x',
          'X',
          'all',
          [
            ['a', '07:10:00', pickup ? category : 0],
            ['b', '07:20:00', 0, pickup ? 0 : category],
          ],
        ],
      ];
      assert.equal(run(await single({ trips })).length, category === 0 || category === 3 ? 1 : 0);
    }
  }
});

test('journey length, departure horizon and query bounds are enforced', async () => {
  const n = await single({
    trips: [
      [
        'long',
        'L',
        'all',
        [
          ['a', '07:00:00'],
          ['b', '11:00:01'],
        ],
      ],
      [
        'late',
        'N',
        'all',
        [
          ['a', '13:00:00'],
          ['b', '13:01:00'],
        ],
      ],
    ],
  });
  assert.equal(run(n).length, 0);
  assert.equal(run(n, { time: '07:01' }).length, 1);
  for (const q of [
    { from: 1 },
    { from: -1 },
    { to: 99 },
    { minutes: 0 },
    { changes: 3 },
    { time: '24:00' },
    { date: '2026-02-31' },
  ])
    assert.throws(() => run(n, q));
});

test('fictional network responds to changes, buffers and two-transfer queries', async () => {
  const n = createNetwork([await demo(date)]);
  assert.deepEqual(lines(run(n, { to: 8 })[0]), ['D12', 'D4']);
  assert.deepEqual(lines(run(n, { to: 8, minutes: 8 })[0]), ['D80']);
  assert.deepEqual(lines(run(n, { to: 8, changes: 0 })[0]), ['D80']);
  assert.equal(run(n, { from: 1, to: 15 })[0].changes, 2);
  assert.equal(run(n, { from: 1, to: 15, changes: 1 }).length, 0);
});

test('static server exposes only public files, including a same-origin worker', async (t) => {
  const server = await listen();
  t.after(() => server.close());
  const root = 'http://127.0.0.1:' + server.address().port + '/';
  const html = await fetch(root + '?lang=en');
  assert.equal(html.status, 200);
  assert.match(html.headers.get('content-security-policy'), /worker-src 'self'/);
  assert.equal(html.headers.get('referrer-policy'), 'no-referrer');
  assert.match(await html.text(), /<main id="app">/);
  const worker = await fetch(root + 'worker.js', { method: 'HEAD' });
  assert.equal(worker.status, 200);
  assert.match(worker.headers.get('content-type'), /javascript/);
  assert.equal(await worker.text(), '');
  for (const name of [
    'tests/fixture.mjs',
    'package.json',
    'data12.zip',
    '.git/config',
    'api/search',
    'unknown',
  ]) {
    assert.equal((await fetch(root + name)).status, 404);
  }
  assert.equal((await fetch(root, { method: 'POST' })).status, 405);
});

test('A missed transfer starts at exactly the planned GTFS point, after the missed service', async () => {
  const net = createNetwork([await demo(date)]);
  const query = { ...regular, to: 8 };
  const result = plan(net, query);
  const saved = { query, result, picked: 0, index: 1 };
  const t = timing(result.journeys[0], 1, query.minutes);
  assert.deepEqual([t.wait, t.walk, t.buffer, t.spare], [420, 60, 180, 180]);
  const next = laterQuery(saved);
  assert.equal(next.changes, 1);
  assert.equal(next.notBefore, t.point.dep + 1);
  const after = plan(net, next);
  assert.equal(local(after.journeys[0].departure).time, '07:43');
  for (const route of after.journeys) {
    assert.ok(route.departure > t.point.dep);
    assert.equal(route.legs[0].stops[0].point, t.point.point);
  }
  assert.equal(local(plan(net, laterQuery(saved, 20)).journeys[0].departure).time, '07:58');
  // A 30-minute offset accepts the departure exactly at the new ready time.
  assert.equal(local(plan(net, laterQuery(saved, 30)).journeys[0].departure).time, '07:58');
  assert.throws(() => laterQuery(saved, 90), /readiness/);
  assert.throws(() => plan(net, { ...next, board: -1 }), /boarding-point/);
  assert.throws(() => plan(net, { ...next, from: 0 }), /boarding-point/);
  assert.throws(() => plan(net, { ...next, notBefore: next.instant + 60 }), /boarding-point/);
});

test('Through vehicles have no transfer timer and do not consume the remaining change limit', async () => {
  const net = createNetwork([await demo(date)]);
  const query = { ...regular, from: 1, to: 15 };
  const result = plan(net, query);
  const j = result.journeys[0];
  const saved = { query, result, picked: 0, index: 2 };
  assert.equal(laterQuery(saved).changes, 0);
  assert.equal(timing(j, 0, 3), null);
  j.legs[1].change = { through: true };
  assert.equal(timing(j, 1, 3), null);
  assert.equal(laterQuery(saved).changes, 1);
  assert.throws(() => laterQuery({ ...saved, index: 1 }), /transfer/);
});

test('A delay crosses the autumn clock fold and midnight on elapsed seconds', async () => {
  const net = createNetwork([await demo(date)]);
  const query = { ...regular, to: 8 };
  const result = plan(net, query);
  const saved = { query, result, picked: 0, index: 1 };
  const point = result.journeys[0].legs[1].stops[0];
  point.dep = wallTimes('2026-10-25', '02:55')[0] + 47;
  let next = laterQuery(saved, 10);
  assert.equal(next.time, '02:05');
  assert.equal(next.instant, wallTimes('2026-10-25', '02:05')[1]);
  assert.equal(next.notBefore - next.instant, 47);
  point.dep = wallTimes('2026-12-14', '23:59')[0] + 59;
  next = laterQuery(saved);
  assert.equal(next.date, '2026-12-15');
  assert.equal(next.time, '00:00');
});
