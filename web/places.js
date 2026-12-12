import { local, serviceRuns, zero } from './clock.js';

export function fold(value) {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function expanded(text) {
  return fold(text)
    .replace(/\bba\b/g, 'bratislava')
    .replace(/\b(?:hl st|hlavna st)\b/g, 'hlavna stanica')
    .replace(/\b(?:as|aut stanica)\b/g, 'autobusova stanica')
    .replace(/\b(?:zs stanica|zel stanica)\b/g, 'zeleznicna stanica');
}

export function distance(a, b) {
  const radians = Math.PI / 180;
  const y = (a.lat - b.lat) * radians;
  const x = (a.lon - b.lon) * radians * Math.cos(((a.lat + b.lat) * radians) / 2);
  return Math.round(6371000 * Math.hypot(x, y));
}

export function connection(a, b) {
  const metres = distance(a, b);
  // An allowance for finding a platform, not a measured walking route.
  const terminal = (a.name === 'Bratislava, AS') !== (b.name === 'Bratislava, AS');
  const walk = Math.ceil((metres * 1.35) / 70) + (terminal ? 3 : 0);
  return { to: b, metres, walk };
}

function display(source, name) {
  const full = source === 'city' && !name.startsWith('Bratislava, ') ? 'Bratislava, ' + name : name;
  if (full === 'Bratislava, AS') return 'Bratislava, Autobusová stanica';
  return full;
}

// The last service day may run past midnight. Check the preceding day too,
// since a 47:xx departure can cross two local dates on a spring DST weekend.
function overnightUntil(feed) {
  const { dep, gate } = feed.calls;
  let last = null;
  for (const date of feed.dates.slice(-2)) {
    const base = zero(date);
    for (const service of feed.services) {
      if (!serviceRuns(service, date)) continue;
      for (const trip of service.trips) {
        // Skip the terminus and calls with no pickup or telephone booking.
        for (let i = trip.last - 1; i >= trip.first; i--) {
          const departure = base + dep[i];
          if (last !== null && departure <= last) break;
          const pickup = gate[i] & 3;
          if (pickup === 0 || pickup === 3) {
            last = departure;
            break;
          }
        }
      }
    }
  }
  return last !== null && local(last).date > feed.end ? last : null;
}

export function createNetwork(feeds) {
  const platforms = [],
    places = [],
    buckets = new Map();
  for (const feed of feeds)
    for (const p of feed.stops) {
      p.global = platforms.length;
      platforms.push(p);
      const title = display(feed.id, p.name),
        key = fold(title);
      if (!buckets.has(key)) buckets.set(key, []);
      const nearby = buckets.get(key);
      let group = nearby.find((g) => g.members.every((member) => distance(member, p) <= 500));
      if (!group) {
        group = { id: places.length, title, members: [], sources: new Set(), zone: new Set() };
        places.push(group);
        nearby.push(group);
      }
      if (group.members.length >= 50) throw Error('platform-count');
      p.group = group.id;
      group.members.push(p);
      group.sources.add(feed.id);
      if (p.zone) group.zone.add(p.zone);
    }
  for (const group of places) {
    for (const p of group.members) p.connections = group.members.map((other) => connection(p, other));
  }
  const publicPlaces = places.map(({ id, title, members, sources, zone }) => {
    const aliases = new Set(members.map((p) => p.name));
    if (title === 'Bratislava, Autobusová stanica') aliases.add('Nivy');
    if (title === 'Bratislava, Hlavná stanica') aliases.add('Železničná stanica');
    return { id, title, aliases: [...aliases], sources: [...sources], zones: [...zone].sort() };
  });
  const dates = [...new Set(feeds.flatMap((f) => f.dates))].sort();
  const meta = feeds.map((feed) => {
    const { id, counts, start, end, version, fetched, dates } = feed;
    return { id, counts, start, end, version, fetched, dates, overnightUntil: overnightUntil(feed) };
  });
  let lastSearchDate = dates.at(-1);
  for (const { overnightUntil } of meta) {
    if (overnightUntil === null) continue;
    const date = local(overnightUntil).date;
    if (date > lastSearchDate) lastSearchDate = date;
  }
  return { feeds, platforms, places, view: { places: publicPlaces, dates, feeds: meta, lastSearchDate } };
}

// Keep the searchable index in the UI thread, so suggestions never leave
// the tab and continue working while the timetable worker is routing.
export function indexPlaces(places) {
  return places.map((p) => {
    const terms = [p.title, p.title.replace(/^Bratislava, /, ''), ...p.aliases];
    return { place: p, terms: [...new Set(terms.flatMap((t) => [fold(t), expanded(t)]))] };
  });
}

export function search(index, query, limit = 10) {
  const q = fold(query),
    long = expanded(query);
  const tokens = long.split(' ');
  const entries = [];
  for (const item of index) {
    let score = Infinity;
    for (const term of item.terms) {
      if (term === q || term === long) score = 0;
      else if (term.startsWith(q) || term.startsWith(long)) score = Math.min(score, 1);
      else if (term.includes(' ' + q) || term.includes(' ' + long)) score = Math.min(score, 2);
      else if (tokens.every((token) => term.includes(token))) score = Math.min(score, 3);
    }
    if (!Number.isFinite(score)) continue;
    const priority = /\b(?:stanica|centrum|namestie)\b/.test(fold(item.place.title)) ? -1 : 0;
    entries.push({ place: item.place, rank: score * 10 + priority });
  }
  return entries
    .sort((a, b) => a.rank - b.rank || a.place.title.localeCompare(b.place.title, 'sk'))
    .slice(0, limit)
    .map((hit) => hit.place);
}
