import { sources } from './sources.js';
import { fetchArchive } from './archive.js';
import { readZip } from './timetable.js';
import { demo } from './demo.js';
import { createNetwork } from './places.js';
import { plan } from './planner.js';

let network;
async function initialise(official) {
  const feeds = [],
    failures = [];
  if (!official) feeds.push(await demo());
  else
    for (const [id, url] of Object.entries(sources)) {
      let phase = 'network';
      const cancel = new AbortController();
      const timer = setTimeout(() => cancel.abort(), 35000);
      try {
        self.postMessage({ kind: 'phase', id, phase });
        const { bytes, fetched } = await fetchArchive(url, cancel.signal, (size, total) => {
          self.postMessage({ kind: 'progress', size, total });
        });
        phase = 'reading';
        self.postMessage({ kind: 'phase', id, phase });
        feeds.push(await readZip(id, bytes, { fetched }));
      } catch (error) {
        failures.push({ id, reason: error.message === 'unsupported' ? 'unsupported' : phase });
      } finally {
        clearTimeout(timer);
      }
    }
  if (!feeds.length) {
    self.postMessage({ kind: 'unavailable', failures });
    return;
  }
  network = createNetwork(feeds);
  self.postMessage({ kind: 'timetable', view: network.view, failures });
}

self.onmessage = async ({ data }) => {
  try {
    if (data.kind === 'initialise') await initialise(data.official === true);
    else if (data.kind === 'plan' && network) {
      const result = plan(network, data.query);
      self.postMessage({ kind: 'result', token: data.token, result });
    }
  } catch (error) {
    self.postMessage({
      kind: 'failure',
      token: data.token,
      reason: error.message === 'wall-time' ? 'wall-time' : 'data',
    });
  }
};
