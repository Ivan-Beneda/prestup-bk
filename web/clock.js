// Times in routing code are epoch seconds. A service-day clock can exceed 24:00.
export const zone = 'Europe/Bratislava';
const format = new Intl.DateTimeFormat('sv-SE', {
  timeZone: zone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export function local(sec = Math.floor(Date.now() / 1000)) {
  const value = format.format(new Date(sec * 1000));
  return { date: value.slice(0, 10), time: value.slice(11, 16), second: value.slice(17, 19) };
}

export function asDate(raw) {
  if (!/^\d{8}$/.test(raw)) throw Error('date');
  const date = raw.slice(0, 4) + '-' + raw.slice(4, 6) + '-' + raw.slice(6);
  if (!isDate(date)) throw Error('date');
  return date;
}
export function isDate(date) {
  if (!/^20\d\d-\d\d-\d\d$/.test(date)) return false;
  const n = Date.parse(date + 'T00:00Z');
  return Number.isFinite(n) && new Date(n).toISOString().slice(0, 10) === date;
}

export function shift(date, n) {
  const ms = Date.parse(date + 'T00:00Z');
  return new Date(ms + n * 86400000).toISOString().slice(0, 10);
}

// Monday = 0, as in the weekday vector of calendar.txt.
export function weekday(date) {
  return (new Date(date + 'T12:00Z').getUTCDay() + 6) % 7;
}

function offsetAt(utc) {
  const clock = local(utc);
  return Date.parse(clock.date + 'T' + clock.time + ':' + clock.second + 'Z') / 1000 - utc;
}

// GTFS defines zero as local noon minus 12 hours, including on DST changes.
export function zero(date) {
  const noon = Date.parse(date + 'T12:00Z') / 1000;
  return noon - offsetAt(noon) - 43200;
}

// Missing and repeated wall times must be distinguishable to the passenger.
export function wallTimes(date, time) {
  if (!isDate(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return [];
  const clock = Date.parse(date + 'T' + time + 'Z') / 1000;
  const offsets = new Set([offsetAt(clock - 43200), offsetAt(clock + 43200)]);
  return [...offsets]
    .map((offset) => clock - offset)
    .filter((sec) => {
      const actual = local(sec);
      return actual.date === date && actual.time === time;
    })
    .sort((a, b) => a - b);
}

export function serviceRuns(service, date) {
  const exception = service.changes.get(date);
  if (exception !== undefined) return exception;
  return date >= service.start && date <= service.end && service.week[weekday(date)];
}

export function timetableSeconds(value) {
  // Hot path for the two times on each of ~860k stop events.
  const p = value.length - 6;
  if ((p !== 1 && p !== 2) || value[p] !== ':' || value[p + 3] !== ':') throw Error('time');
  const a = value.charCodeAt(0) - 48,
    b = value.charCodeAt(p - 1) - 48,
    c = value.charCodeAt(p + 1) - 48,
    d = value.charCodeAt(p + 2) - 48,
    e = value.charCodeAt(p + 4) - 48,
    f = value.charCodeAt(p + 5) - 48;
  const h = p === 2 ? a * 10 + b : a;
  if (
    a < 0 ||
    a > 9 ||
    b < 0 ||
    b > 9 ||
    c < 0 ||
    c > 5 ||
    d < 0 ||
    d > 9 ||
    e < 0 ||
    e > 5 ||
    f < 0 ||
    f > 9 ||
    h >= 48
  )
    throw Error('time');
  return h * 3600 + (c * 10 + d) * 60 + e * 10 + f;
}
