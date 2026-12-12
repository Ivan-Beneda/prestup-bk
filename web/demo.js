// Deliberately fictional stops, line codes, coordinates and times. The
// practice network goes through the same parser and router as a download.
import { shift, local } from './clock.js';
import { readTimetable } from './timetable.js';

const locations = [
  ['Javorové, Námestie', 48.334, 17.245],
  ['Javorové, Škola', 48.32, 17.244],
  ['Javorové, Mlyn', 48.296, 17.223],
  ['Modrý Háj, Park', 48.268, 17.22],
  ['Modrý Háj, Most', 48.235, 17.188],
  ['Brehov, Výstavisko', 48.221, 17.165],
  ['Brehov, Tržnica', 48.207, 17.157],
  ['Brehov, Divadlo', 48.197, 17.136],
  ['Brehov, Hlavná stanica', 48.17, 17.129],
  ['Brehov, Prístav', 48.158, 17.175],
  ['Modrý Háj, Jazero', 48.211, 17.204],
  ['Modrý Háj, Kaštieľ', 48.238, 17.259],
  ['Modrý Háj, Štadión', 48.21, 17.239],
  ['Javorové, Vinice', 48.28, 17.281],
  ['Brehov, Nemocnica', 48.167, 17.097],
  ['Brehov, Botanická záhrada', 48.163, 17.067],
];
const stamp = (date) => date.replaceAll('-', '');
const clock = (min) => Math.floor(min / 60) + ':' + String(min % 60).padStart(2, '0') + ':00';

export function sampleTables(date = local().date) {
  const tables = {
    agency: ['agency_id,agency_name,agency_timezone', 'D,Demo,Europe/Bratislava'],
    stops: ['stop_id,stop_name,stop_lat,stop_lon,platform_code,zone_id'],
    routes: ['route_id,route_short_name,route_type,route_color'],
    trips: ['route_id,service_id,trip_id,trip_headsign'],
    stop_times: ['trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type,drop_off_type'],
    calendar: [
      'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date',
      'all,1,1,1,1,1,1,1,' + stamp(shift(date, -180)) + ',' + stamp(shift(date, 180)),
      'work,1,1,1,1,1,0,0,' + stamp(shift(date, -180)) + ',' + stamp(shift(date, 180)),
    ],
  };
  for (const [index, [name, lat, lon]] of locations.entries()) {
    for (const [k, platform] of ['A', 'B', 'C', 'D'].entries()) {
      const offset = k * 0.00019;
      tables.stops.push(
        [index + platform, '"' + name + '"', lat + offset, lon + offset, platform, ''].join(',')
      );
    }
  }
  let count = 0;
  function route(code, color, type, path, offsets, out, back, interval, last = 23, service = 'all') {
    tables.routes.push([code, code, type, color].join(','));
    for (const reverse of [false, true]) {
      const sequence = reverse ? [...path].reverse() : path;
      const times = reverse ? offsets.map((_, i) => offsets.at(-1) - offsets.at(-i - 1)) : offsets;
      const platform = code === 'D4' || code === 'D6' ? (reverse ? 'D' : 'C') : reverse ? 'B' : 'A';
      for (let minute = reverse ? back : out; minute < (last + 1) * 60; minute += interval) {
        count++;
        const head = locations[sequence.at(-1)][0];
        tables.trips.push([code, service, count, '"' + head + '"'].join(','));
        sequence.forEach((place, i) => {
          const time = clock(minute + times[i]);
          tables.stop_times.push(
            [
              count,
              time,
              time,
              place + platform,
              i + 1,
              i === sequence.length - 1 ? 1 : 0,
              i === 0 ? 1 : 0,
            ].join(',')
          );
        });
      }
    }
  }
  route('D12', '075EBD', 3, [0, 1, 2, 3, 4], [0, 3, 7, 10, 15], 306, 305, 30);
  route('D4', 'C22D3E', 0, [4, 5, 6, 7, 8], [0, 4, 8, 11, 15], 298, 285, 15);
  route('D80', '08715D', 3, [0, 13, 11, 12, 10, 9, 8], [0, 9, 16, 22, 29, 39, 46], 312, 330, 60);
  route('D6', '65429A', 11, [8, 14, 15], [0, 6, 12], 295, 292, 15);
  route('D24', '8B4F09', 3, [13, 3, 4, 10, 9], [0, 9, 14, 19, 30], 331, 341, 60, 21, 'work');
  route('DN1', '262D45', 3, [0, 3, 4, 6, 8, 15], [0, 10, 17, 26, 34, 48], 1446, 1456, 90, 27);
  return Object.fromEntries(Object.entries(tables).map(([key, rows]) => [key, rows.join('\n')]));
}

export function demo(date = local().date) {
  const tables = sampleTables(date);
  return readTimetable('demo', (name) => tables[name] || null);
}
