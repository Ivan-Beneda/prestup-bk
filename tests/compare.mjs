import { readFile } from 'node:fs/promises';
import { readZip } from '../web/timetable.js';
import { createNetwork } from '../web/places.js';
import { plan } from '../web/planner.js';

const network = createNetwork([
  await readZip('region', await readFile(process.argv[2])),
  await readZip('city', await readFile(process.argv[3])),
]);
const identify = (title) => network.view.places.find((p) => p.title === title).id;
let raw = '';
for await (const chunk of process.stdin) raw += chunk;
const answers = JSON.parse(raw).map(([x, y, date, time, changes, minutes]) => {
  const { total, journeys } = plan(network, {
    from: identify(x),
    to: identify(y),
    date,
    time,
    changes,
    minutes,
  });
  return {
    count: total,
    journeys: journeys.map((j) => [j.departure, j.arrival, j.changes]),
    through: journeys.some((j) => j.legs.some((l) => l.change?.through)),
  };
});
process.stdout.write(JSON.stringify({ groups: network.places.length, answers }));
