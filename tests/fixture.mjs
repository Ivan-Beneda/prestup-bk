// Small in-memory GTFS fixtures. Names exercise matching across operators.
// Every line code and event below is invented solely for automated tests.
import { crc32, deflateRawSync } from 'node:zlib';

const quoted = (value) =>
  /[,"\n]/.test(String(value)) ? '"' + String(value).replaceAll('"', '""') + '"' : String(value);
function csv(rows) {
  return rows.map((row) => row.map(quoted).join(',')).join('\r\n') + '\r\n';
}

export function fixture({
  city = false,
  start = '20261201',
  end = '20270331',
  stops,
  trips,
  transfers = [],
  calendar,
  exceptions = [],
} = {}) {
  const names =
    stops ??
    (city
      ? [
          ['a', 'Patrónka', 48.16, 17.1, 'C'],
          ['b', 'Most SNP', 48.14, 17.115, 'D'],
          ['h', 'Hlavná stanica', 48.15, 17.095, 'Y'],
          ['l', 'Letisko / Airport', 48.153, 17.2, 'A'],
        ]
      : [
          ['a', 'Stupava, Centrum', 48.27, 17.03, 'A'],
          ['b', 'Bratislava, Patrónka', 48.16, 17.1, 'B'],
          ['m', 'Malacky, Žel. stanica', 48.43, 17.04, '6'],
          ['s', 'Bratislava, AS', 48.14691, 17.12887, 'V'],
        ]);
  const journeys =
    trips ??
    (city
      ? [
          [
            'slow',
            'T1',
            'all',
            [
              ['a', '07:35:00'],
              ['b', '08:02:00'],
            ],
          ],
          [
            'fast',
            'T2',
            'all',
            [
              ['a', '07:37:15'],
              ['b', '07:47:45'],
            ],
          ],
          [
            'pm',
            'T3',
            'all',
            [
              ['a', '08:03:00'],
              ['b', '08:34:30'],
            ],
          ],
          [
            'late',
            'T3',
            'all',
            [
              ['a', '24:40:00'],
              ['b', '24:54:00'],
            ],
          ],
          [
            'city',
            'T4',
            'all',
            [
              ['h', '07:00:00'],
              ['l', '07:30:00'],
            ],
          ],
        ]
      : [
          [
            'first',
            'R1',
            'all',
            [
              ['a', '07:10:00'],
              ['b', '07:30:00'],
            ],
          ],
          [
            'second',
            'R2',
            'all',
            [
              ['a', '07:40:00'],
              ['b', '08:00:00'],
            ],
          ],
          [
            'night',
            'RN',
            'all',
            [
              ['a', '24:10:00'],
              ['b', '24:33:00'],
            ],
          ],
          [
            'regional',
            'RT',
            'all',
            [
              ['m', '08:03:00'],
              ['b', '08:40:00'],
            ],
          ],
        ]);
  const labels = new Map(names.map((row) => row.slice(0, 2)));
  const data = {
    agency: csv([
      ['agency_name', 'agency_timezone'],
      ['Test', 'Europe/Bratislava'],
    ]),
    calendar: csv([
      [
        'service_id',
        'monday',
        'tuesday',
        'wednesday',
        'thursday',
        'friday',
        'saturday',
        'sunday',
        'start_date',
        'end_date',
      ],
      ...(calendar ?? [['all', 1, 1, 1, 1, 1, 1, 1, start, end]]),
    ]),
    calendar_dates: csv([['service_id', 'date', 'exception_type'], ...exceptions]),
    stops: csv([['stop_id', 'stop_name', 'stop_lat', 'stop_lon', 'platform_code'], ...names]),
    routes: csv([
      ['route_id', 'route_short_name', 'route_type'],
      ...[...new Set(journeys.map((t) => t[1]))].map((code) => [code, code, 3]),
    ]),
    trips: csv([
      ['trip_id', 'route_id', 'service_id', 'trip_headsign'],
      ...journeys.map(([id, line, service, times]) => [id, line, service, labels.get(times.at(-1)[0])]),
    ]),
    stop_times: csv([
      [
        'trip_id',
        'stop_id',
        'arrival_time',
        'departure_time',
        'stop_sequence',
        'pickup_type',
        'drop_off_type',
      ],
      ...journeys.flatMap(([id, , , times]) =>
        times.map(([stop, arrival, pickup = 0, drop = 0, dep = arrival], i) => [
          id,
          stop,
          arrival,
          dep,
          i + 1,
          pickup,
          drop,
        ])
      ),
    ]),
    transfers: csv([
      ['from_stop_id', 'to_stop_id', 'from_trip_id', 'to_trip_id', 'transfer_type'],
      ...transfers,
    ]),
  };
  return data;
}

export function zip(tables, { store = false } = {}) {
  const records = [],
    entries = [];
  let offset = 0;
  for (const [name, text] of Object.entries(tables)) {
    const label = Buffer.from(name + '.txt');
    const raw = Buffer.from(text);
    const bytes = store ? raw : deflateRawSync(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(store ? 0 : 8, 8);
    local.writeUInt32LE(crc32(raw), 14);
    local.writeUInt32LE(bytes.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(label.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    local.copy(entry, 6, 4, 30);
    entry.writeUInt32LE(offset, 42);
    records.push(local, label, bytes);
    entries.push(entry, label);
    offset += local.length + label.length + bytes.length;
  }
  const directory = Buffer.concat(entries);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length / 2, 8);
  end.writeUInt16LE(entries.length / 2, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...records, directory, end]);
}
