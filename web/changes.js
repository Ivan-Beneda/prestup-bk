import { local } from './clock.js';

// All time arithmetic uses elapsed seconds. Two visually identical wall clocks at
// a DST change need not refer to the same vehicle or even the same hour.
export function timing(journey, index, minutes) {
  const leg = journey.legs[index];
  if (!leg?.change || leg.change.through) return null;
  const before = journey.legs[index - 1].stops.at(-1);
  const point = leg.stops[0];
  const wait = point.dep - before.arr;
  const walk = leg.change.walk * 60;
  const buffer = minutes * 60;
  return { point, wait, walk, buffer, spare: wait - walk - buffer };
}

export const readiness = [0, 5, 10, 20, 30];

// The traveller is already at the originally planned boarding point. Do not
// silently move to another platform with a similar name, or count through trips
// as changes. The first second after the missed departure is still eligible.
export function laterQuery(saved, extra = 0) {
  if (!readiness.includes(extra)) throw Error('readiness');
  const { query, result, picked, index } = saved;
  const journey = result.journeys[picked];
  const transfer = timing(journey, index, query.minutes);
  if (!transfer || transfer.point.place === query.to) throw Error('transfer');
  const { dep, place, point } = transfer.point;
  const used = journey.legs.slice(0, index + 1).filter(l => l.change && !l.change.through).length;
  const notBefore = dep + Math.max(1, extra * 60);
  const instant = Math.floor(notBefore / 60) * 60;
  const { date, time } = local(instant);
  return {
    from: place, to: query.to, date, time, instant, board: point, notBefore,
    changes: query.changes - used, minutes: query.minutes,
  };
}
