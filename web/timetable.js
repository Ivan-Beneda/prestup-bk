import { asDate, serviceRuns, shift, timetableSeconds, zone } from './clock.js';
import { archive } from './archive.js';

const dayNames = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

// One allocation per row on the common unquoted stop_times path. Handling
// quotes separately keeps memory proportional to a row, not a second table.
export function readCSV(text, required, limit, visit) {
  if (text == null) throw Error('missing');
  let columns,
    position = text.charCodeAt(0) === 0xfeff ? 1 : 0,
    n = 0;
  while (position < text.length) {
    let end = text.indexOf('\n', position);
    if (end < 0) end = text.length;
    const line = text.slice(position, text[end - 1] === '\r' ? end - 1 : end);
    if (!line) {
      position = end + 1;
      continue;
    }
    if (line.length > 16384) throw Error('row');
    let fields;
    if (!line.includes('"')) {
      fields = line.split(',');
      position = end + 1;
    } else {
      const begin = position;
      fields = [];
      while (true) {
        let field = '';
        if (text[position] === '"') {
          position++;
          for (;;) {
            const quote = text.indexOf('"', position);
            if (quote < 0 || quote - begin > 16384) throw Error('quotes');
            field += text.slice(position, quote);
            position = quote + 1;
            if (text[position] !== '"') break;
            position++;
            field += '"';
          }
        } else {
          const start = position;
          while (position < text.length && !['\r', '\n', ','].includes(text[position])) {
            if (text[position] === '"' || position - begin > 16384) throw Error('csv');
            position++;
          }
          field = text.slice(start, position);
        }
        fields.push(field);
        if (text[position] === ',') {
          position++;
          continue;
        }
        if (text[position] === '\r') position++;
        if (position < text.length && text[position] !== '\n') throw Error('separator');
        position++;
        break;
      }
    }
    if (!columns) {
      if (fields.length > 100 || new Set(fields).size !== fields.length) throw Error('columns');
      const map = Object.create(null);
      fields.forEach((value, i) => {
        map[value] = i;
      });
      if (required.some((key) => map[key] === undefined)) throw Error('column');
      columns = { length: fields.length, map };
    } else {
      if (fields.length !== columns.length || ++n > limit) throw Error('row');
      visit(fields, columns.map);
    }
  }
  if (!columns) throw Error('header');
  return n;
}
function label(raw, max, allowEmpty = false) {
  const value = (raw || '').trim().normalize('NFC');
  if (
    (!allowEmpty && !value) ||
    value.length > max ||
    /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(value)
  )
    throw Error('label');
  return value;
}
function add(map, id, obj) {
  if (!id || id.length > 120 || map.has(id)) throw Error('id');
  map.set(id, obj);
}
const get = (map, id) => {
  const item = map.get(id);
  if (item === undefined) throw Error('reference');
  return item;
};
function category(type) {
  if (type == null || type === '' || type === '0') return 0;
  if (type === '1' || type === '2' || type === '3') return Number(type);
  throw Error('gate');
}

function readCalls(text, trips, stops) {
  if (!text) throw Error('missing');
  let capacity = 1;
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) {
    if (++capacity > 1400000) throw Error('limit');
  }
  const calls = {
    stop: new Uint16Array(capacity),
    arr: new Uint32Array(capacity),
    dep: new Uint32Array(capacity),
    gate: new Uint8Array(capacity),
    head: new Map(),
  };
  let i = 0,
    current = null,
    sequence = -1;
  const columns = ['trip_id', 'arrival_time', 'departure_time', 'stop_id', 'stop_sequence'];
  readCSV(text, columns, capacity, (row, c) => {
    const trip = get(trips, row[c.trip_id]);
    const stop = get(stops, row[c.stop_id]);
    if (trip !== current) {
      if (trip.first !== -1) throw Error('grouping');
      current = trip;
      trip.first = i;
      sequence = -1;
    }
    const seq = Number(row[c.stop_sequence]);
    if (!Number.isSafeInteger(seq) || seq <= sequence) throw Error('sequence');
    const arr = timetableSeconds(row[c.arrival_time]);
    const dep = timetableSeconds(row[c.departure_time]);
    if (dep < arr || (trip.first < i && calls.dep[i - 1] > arr)) throw Error('order');
    calls.stop[i] = stop.index;
    calls.arr[i] = arr;
    calls.dep[i] = dep;
    calls.gate[i] = category(row[c.pickup_type]) | (category(row[c.drop_off_type]) << 2);
    // Detach rare headsign substrings from the large stop_times source.
    if (row[c.stop_headsign]) calls.head.set(i, Array.from(label(row[c.stop_headsign], 160)).join(''));
    trip.last = i;
    sequence = seq;
    i++;
  });
  if (!i) throw Error('empty');
  for (const trip of trips.values()) if (trip.first < 0 || trip.last <= trip.first) throw Error('calls');
  calls.count = i;
  return calls;
}

function readTransfers(text, trips, stops, calls) {
  if (!text) return;
  readCSV(text, ['from_stop_id', 'to_stop_id', 'transfer_type'], 60000, (r, c) => {
    const from = get(stops, r[c.from_stop_id]),
      to = get(stops, r[c.to_stop_id]);
    const type = r[c.transfer_type] || '0';
    if (!['0', '4'].includes(type)) throw Error('unsupported-transfer');
    if (type === '0' && (!r[c.from_trip_id] || !r[c.to_trip_id])) return;
    const before = get(trips, r[c.from_trip_id]),
      after = get(trips, r[c.to_trip_id]);
    if (type === '4') {
      // Only the unambiguous linked-trip variant published by the regional feed.
      if (
        from !== to ||
        before.link ||
        after.previous ||
        before === after ||
        before.service !== after.service ||
        calls.stop[before.last] !== from.index ||
        calls.stop[after.first] !== to.index ||
        calls.arr[before.last] > calls.dep[after.first] ||
        calls.dep[before.first] >= calls.dep[after.first]
      )
        throw Error('in-seat');
      before.link = after;
      after.previous = before;
    } else {
      // Specific recommendations can bridge two neighbouring names. They
      // never override the transfer buffer or the passenger's stop restrictions.
      if (!before.recommended) before.recommended = [];
      before.recommended.push({ from, to, after });
    }
  });
}

export async function readTimetable(id, table, metadata = {}) {
  const feed = { id, ...metadata };
  readCSV(await table('agency'), ['agency_timezone'], 20, (r, c) => {
    if (r[c.agency_timezone] !== zone) throw Error('timezone');
  });
  const info = await table('feed_info');
  if (info)
    readCSV(info, [], 1, (r, c) => {
      if (r[c.feed_version]) feed.version = label(r[c.feed_version], 60);
      if (r[c.feed_start_date]) feed.publishedFrom = asDate(r[c.feed_start_date]);
      if (r[c.feed_end_date]) feed.publishedTo = asDate(r[c.feed_end_date]);
    });
  const freq = await table('frequencies');
  if (freq && readCSV(freq, ['trip_id'], 1, () => {})) throw Error('frequencies');

  const services = new Map();
  const calendar = await table('calendar');
  if (calendar)
    readCSV(calendar, ['service_id', 'start_date', 'end_date', ...dayNames], 1000, (r, c) => {
      const week = dayNames.map((day) => {
        if (!['0', '1'].includes(r[c[day]])) throw Error('weekday');
        return r[c[day]] === '1';
      });
      const start = asDate(r[c.start_date]),
        end = asDate(r[c.end_date]);
      if (start > end) throw Error('range');
      add(services, r[c.service_id], { start, end, week, changes: new Map(), trips: [] });
    });
  const exceptions = await table('calendar_dates');
  if (exceptions)
    readCSV(exceptions, ['service_id', 'date', 'exception_type'], 120000, (r, c) => {
      const date = asDate(r[c.date]);
      const key = r[c.service_id];
      if (!services.has(key))
        add(services, key, {
          start: date,
          end: date,
          week: Array(7).fill(false),
          changes: new Map(),
          trips: [],
        });
      const service = services.get(key);
      if (!['1', '2'].includes(r[c.exception_type])) throw Error('exception');
      add(service.changes, date, r[c.exception_type] === '1');
    });
  if (!services.size || services.size > 1000) throw Error('services');

  const stops = new Map(),
    lines = new Map(),
    trips = new Map();
  readCSV(await table('stops'), ['stop_id', 'stop_name', 'stop_lat', 'stop_lon'], 10000, (r, c) => {
    if (Number(r[c.location_type] || 0) !== 0 || r[c.parent_station]) throw Error('stop-type');
    const lat = Number(r[c.stop_lat]),
      lon = Number(r[c.stop_lon]);
    if (!(lat >= 46 && lat <= 50 && lon >= 15 && lon <= 20)) throw Error('area');
    const stop = {
      name: label(r[c.stop_name], 140),
      lat,
      lon,
      index: stops.size,
      platform: label(r[c.platform_code], 24, true),
      zone: label(r[c.zone_id], 24, true),
    };
    add(stops, r[c.stop_id], stop);
  });
  readCSV(await table('routes'), ['route_id', 'route_short_name', 'route_type'], 3000, (r, c) => {
    const type = r[c.route_type],
      color = r[c.route_color];
    if (!['0', '3', '11'].includes(type)) throw Error('route-type');
    add(lines, r[c.route_id], {
      code: label(r[c.route_short_name], 20),
      type: Number(type),
      color: /^[A-Fa-f0-9]{6}$/.test(color) ? '#' + color : null,
      source: id,
    });
  });
  readCSV(await table('trips'), ['trip_id', 'service_id', 'route_id'], 90000, (r, c) => {
    const service = get(services, r[c.service_id]),
      line = get(lines, r[c.route_id]);
    const trip = {
      id: r[c.trip_id],
      head: label(r[c.trip_headsign], 160, true),
      service,
      line,
      first: -1,
      last: -1,
      link: null,
      previous: null,
      recommended: null,
    };
    add(trips, trip.id, trip);
    service.trips.push(trip);
  });
  if (!trips.size || !lines.size || !stops.size) throw Error('empty');
  feed.calls = readCalls(await table('stop_times'), trips, stops);
  readTransfers(await table('transfers'), trips, stops, feed.calls);
  feed.stops = [...stops.values()];
  feed.services = [...services.values()].filter((s) => s.trips.length > 0);
  feed.counts = { routes: lines.size, trips: trips.size, events: feed.calls.count, stops: stops.size };
  const limits = [];
  for (const s of feed.services) limits.push(s.start, s.end, ...s.changes.keys());
  limits.sort();
  const dates = [];
  for (let date = limits[0], n = 0; date <= limits.at(-1); date = shift(date, 1)) {
    if (++n > 1100) throw Error('range');
    if (feed.services.some((s) => serviceRuns(s, date))) dates.push(date);
  }
  if (!dates.length) throw Error('empty');
  feed.dates = dates;
  feed.start = dates[0];
  feed.end = dates.at(-1);
  return feed;
}

export function readZip(id, bytes, metadata) {
  return readTimetable(id, archive(bytes), metadata);
}
