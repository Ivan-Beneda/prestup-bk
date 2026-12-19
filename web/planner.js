import { serviceRuns, shift, wallTimes, zero } from './clock.js';
import { connection } from './places.js';

export const windowHours = 6;
const maxDuration = 4 * 3600;

function instances(network, date, start, limit) {
  const chains = [];
  // GTFS clocks run up to 47:59:59 in the supported feeds. The extra day
  // on both sides covers offset changes near midnight on DST weekends.
  for (let day = -2; day <= 2; day++) {
    const serviceDate = shift(date, day);
    const base = zero(serviceDate);
    if (base > limit || base + 172800 < start) continue;
    for (const feed of network.feeds) {
      const { arr, dep } = feed.calls;
      for (const service of feed.services) {
        if (!serviceRuns(service, serviceDate)) continue;
        for (const trip of service.trips) {
          if (trip.previous || base + dep[trip.first] > limit) continue;
          let last = trip;
          while (last.link) last = last.link;
          if (base + arr[last.last] < start) continue;
          const runs = [];
          for (let t = trip; t; t = t.link) runs.push(t);
          chains.push({ base, serviceDate, feed, runs });
        }
      }
    }
  }
  return chains;
}

function allowed(gate) {
  // 1 forbids boarding/alighting, 2 requires a phone arrangement.
  return gate === 0 || gate === 3;
}

// For a fixed boarding event, earlier arrival wins, then fewer changes
// and less transfer walking. Staying aboard breaks a remaining tie.
function improves(a, b) {
  return (
    !b ||
    a.arrival < b.arrival ||
    (a.arrival === b.arrival && (a.changes < b.changes || (a.changes === b.changes && a.walk < b.walk)))
  );
}

function prepare(previous) {
  for (const events of previous.byStop) {
    if (!events.length) continue;
    events.sort((a, b) => a.dep - b.dep);
    let best;
    for (let i = events.length - 1; i >= 0; i--) {
      const event = events[i];
      if (improves(event, best)) best = event;
      event.suffix = best;
    }
  }
}

function atOrAfter(events, ready) {
  let a = 0,
    b = events.length;
  while (a < b) {
    const m = (a + b) >>> 1;
    if (events[m].dep < ready) a = m + 1;
    else b = m;
  }
  return events[a]?.suffix;
}

function transfer(best, next, passage, at, run) {
  if (!next) return best;
  const arrival = next.arrival,
    changes = next.changes + 1,
    walk = next.walk + passage.walk;
  if (!improves({ arrival, changes, walk }, best)) return best;
  return { at, run, arrival, changes, walk, next, passage };
}

// One reverse pass per allowed boarding. For a fixed alighting time, a
// binary search finds the best remaining ride leaving *after* the entire
// change allowance. Later but faster departures can beat an earlier bus.
function scan(network, chains, from, to, start, firstEnd, end, reserve, rounds, board) {
  const candidates = [];
  const bridges = new Set();
  for (const { runs } of chains)
    for (const trip of runs) {
      if (!trip.recommended) continue;
      for (const r of trip.recommended) if (r.from.group !== r.to.group) bridges.add(r.after);
    }
  let previous = null;
  for (let round = 1; round <= rounds; round++) {
    const output =
      round === rounds
        ? null
        : {
            byStop: network.platforms.map(() => []),
            specific: new Map(),
          };
    for (const chain of chains) {
      const { base, runs, feed } = chain;
      const { stop, dep, arr, gate } = feed.calls;
      let best = null;
      for (let run = runs.length - 1; run >= 0; run--) {
        const trip = runs[run];
        for (let i = trip.last; i >= trip.first; i--) {
          const departure = dep[i] + base;
          if (departure < start) break;
          const arrival = arr[i] + base;
          if (arrival > end) continue;
          const p = feed.stops[stop[i]];
          const origin = p.group === from && departure < firstEnd &&
            (board === undefined || p.global === board);
          if (
            best &&
            (origin || output) &&
            i < trip.last &&
            allowed(gate[i] & 3) &&
            departure <= best.arrival
          ) {
            const event = {
              dep: departure,
              chain,
              run,
              at: i,
              best,
              arrival: best.arrival,
              changes: best.changes,
              walk: best.walk,
            };
            if (origin && event.arrival - departure <= maxDuration) candidates.push(event);
            if (output) {
              output.byStop[p.global].push(event);
              if (bridges.has(trip)) {
                if (!output.specific.has(trip)) output.specific.set(trip, []);
                output.specific.get(trip).push(event);
              }
            }
          }
          if (i === trip.first || !allowed(gate[i] >> 2)) continue;
          if (p.group === to) {
            const direct = { at: i, run, arrival, changes: 0, walk: 0, next: null, passage: null };
            if (improves(direct, best)) best = direct;
          } else if (previous && arrival + reserve <= end) {
            for (const path of p.connections) {
              const events = previous.byStop[path.to.global];
              if (!events.length) continue;
              const next = atOrAfter(events, arrival + reserve + path.walk * 60);
              best = transfer(best, next, path, i, run);
            }
            for (const link of trip.recommended || []) {
              if (link.from !== p || p.group === link.to.group) continue;
              const path = connection(p, link.to);
              if (path.metres > 350) continue;
              for (const next of previous.specific.get(link.after) || []) {
                if (next.chain.base !== base || stop[next.at] !== link.to.index) continue;
                if (next.dep >= arrival + reserve + path.walk * 60) best = transfer(best, next, path, i, run);
              }
            }
          }
        }
      }
    }
    if (output) prepare(output);
    previous = output;
  }
  return candidates;
}

function pareto(candidates) {
  // Later departure, earlier arrival and fewer changes are desirable.
  // Sort by decreasing departure to prune dominated options in one pass.
  candidates.sort(
    (a, b) => b.dep - a.dep || a.arrival - b.arrival || a.changes - b.changes || a.walk - b.walk
  );
  const arrivals = [Infinity, Infinity, Infinity];
  const options = [];
  for (const journey of candidates) {
    const n = journey.changes;
    if (arrivals[n] <= journey.arrival) continue;
    options.push(journey);
    for (let i = n; i < arrivals.length; i++) arrivals[i] = Math.min(arrivals[i], journey.arrival);
  }
  return options.sort((a, b) => a.arrival - b.arrival || a.changes - b.changes || b.dep - a.dep);
}

function describe(network, event) {
  const legs = [];
  let change = null;
  for (let current = event; current; current = current.best.next) {
    const { base, runs, feed, serviceDate } = current.chain;
    const { arr, dep, stop, head } = feed.calls;
    for (let run = current.run; run <= current.best.run; run++) {
      const trip = runs[run],
        first = run === current.run ? current.at : trip.first,
        last = run === current.best.run ? current.best.at : trip.last;
      const stops = [];
      for (let i = first; i <= last; i++) {
        const p = feed.stops[stop[i]];
        const { title } = network.places[p.group];
        stops.push({
          place: p.group,
          point: p.global,
          title,
          name: p.name,
          platform: p.platform,
          zone: p.zone,
          lat: p.lat,
          lon: p.lon,
          arr: base + arr[i],
          dep: base + dep[i],
        });
      }
      legs.push({
        line: trip.line,
        head: head.get(first) || trip.head || feed.stops[stop[trip.last]].name,
        day: serviceDate,
        change: run === current.run ? change : { through: true },
        stops,
      });
    }
    const link = current.best.passage;
    if (link) change = { metres: link.metres, walk: link.walk, through: false };
  }
  return { departure: event.dep, arrival: event.arrival, changes: event.changes, legs };
}

export function plan(network, { from, to, date, time, changes = 2, minutes = 3, instant, board, notBefore }) {
  if (
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    !network.places[from] ||
    !network.places[to] ||
    from === to
  )
    throw Error('places');
  if (![0, 1, 2].includes(changes) || !Number.isInteger(minutes) || minutes < 1 || minutes > 30)
    throw Error('parameters');
  const instants = wallTimes(date, time);
  if (!instants.length) throw Error('wall-time');
  // A manually entered wall time defaults to its first occurrence. Navigation
  // and "now" can also identify the exact instant in the repeated autumn hour.
  const minute = instants.includes(instant) ? instant : instants[0];
  // A continuation is tied to a boarding point of this particular feed snapshot.
  if (board !== undefined || notBefore !== undefined) {
    if (!Number.isInteger(board) || network.platforms[board]?.group !== from ||
        !Number.isInteger(notBefore) || notBefore < minute || notBefore >= minute + 60)
      throw Error('boarding-point');
  }
  const start = notBefore ?? minute,
    firstEnd = start + windowHours * 3600,
    end = firstEnd + maxDuration;
  const chains = instances(network, date, start, end);
  const candidates = scan(network, chains, from, to, start, firstEnd, end, minutes * 60, changes + 1, board);
  const results = pareto(candidates);
  return {
    start,
    firstEnd,
    repeatedHour: instants.length > 1,
    total: results.length,
    journeys: results.slice(0, 60).map((event) => describe(network, event)),
  };
}
