import { h, t, lineClass } from './display.js';

// Local equirectangular projection of the scheduled stop coordinates only.
// No street network, guessed bend between stops or third-party map tiles.
export function diagram(journey, large = false, active = -1) {
  const points = journey.legs.flatMap((leg) => leg.stops);
  const mean = points.reduce((s, p) => s + p.lat, 0) / points.length;
  const project = (p) => [p.lon * 111195 * Math.cos((mean * Math.PI) / 180), -p.lat * 111195];
  const xy = points.map(project);
  const xx = xy.map((pair) => pair[0]),
    yy = xy.map((pair) => pair[1]);
  const x0 = Math.min(...xx),
    x1 = Math.max(...xx),
    y0 = Math.min(...yy),
    y1 = Math.max(...yy);
  const w = large ? 480 : 250,
    hgt = large ? 385 : 270;
  const k = Math.min((w - 68) / Math.max(x1 - x0, 80), (hgt - 78) / Math.max(y1 - y0, 80));
  const coords = xy.map(([x, y]) => [
    +(w / 2 + (x - (x1 + x0) / 2) * k).toFixed(2),
    +(hgt / 2 - 3 + (y - (y1 + y0) / 2) * k).toFixed(2),
  ]);
  const metres = 74 / k;
  const scale = Math.pow(10, Math.floor(Math.log10(metres)));
  const unit = [1, 2, 5].filter((n) => n * scale <= metres).at(-1) * scale;
  let grid = '',
    paths = '',
    circles = '',
    marks = [],
    counter = 0,
    changing = 0;
  for (let x = 14; x < w; x += 24) grid += `M${x} 0v${hgt}`;
  for (let y = 18; y < hgt; y += 24) grid += `M0 ${y}h${w}`;
  for (const [i, leg] of journey.legs.entries()) {
    const calls = coords.slice(counter, counter + leg.stops.length);
    const from = calls[0];
    if (i === 0) marks.push({ pair: from, text: 'A' });
    else if (!leg.change.through) {
      const before = coords[counter - 1];
      paths += `<path d="M${before}L${from}" stroke="#344665" stroke-dasharray="3 4" stroke-width="2.6"/>`;
      marks.push({ pair: from, text: String(++changing) });
    }
    paths += `<path d="M${calls.join(' L')}" stroke="#fff" stroke-width="${large ? 11 : 8}"/>
    <path d="M${calls.join(' L')}" class="${lineClass(i)}" stroke="currentColor" stroke-width="${large ? 6 : 5}"/>`;
    circles += calls
      .map(
        ([x, y]) =>
          `<circle class="${lineClass(i)}" cx="${x}" cy="${y}" r="${large ? 3.5 : 2.6}" fill="white" stroke="currentColor" stroke-width="1.8"/>`
      )
      .join('');
    counter += calls.length;
  }
  marks.push({ pair: coords.at(-1), text: 'B' });
  let captions = '';
  const placed = [];
  for (const { pair, text } of marks) {
    const [x, y] = pair;
    const radius = large ? 15 : 12;
    let px = x,
      py = y;
    const collides = (a, b) => placed.some(([u, v]) => Math.hypot(u - a, v - b) < radius * 2 + 2);
    if (collides(px, py)) {
      outward: for (let ring = 1; ring <= 4; ring++)
        for (let m = 0; m < 8; m++) {
          const a = x + Math.sin((m * Math.PI) / 4) * ring * (2 * radius + 3);
          const b = y + Math.cos((m * Math.PI) / 4) * ring * (2 * radius + 3);
          if (
            a < radius + 2 ||
            a > w - radius - 2 ||
            b < radius + 2 ||
            b > hgt - radius - 18 ||
            collides(a, b)
          )
            continue;
          px = a;
          py = b;
          break outward;
        }
      captions += `<path d="M${x} ${y}L${px} ${py}" stroke="#162b47" stroke-width="1.6"/>`;
    }
    placed.push([px, py]);
    captions += `<g transform="translate(${px} ${py})"><circle r="${radius}" fill="${isNaN(Number(text)) ? '#112e50' : '#ffd041'}" stroke="#fff" stroke-width="2"/>
    <text text-anchor="middle" fill="${isNaN(Number(text)) ? 'white' : '#112e50'}" y="${large ? 5 : 4.5}" font-weight="800" font-size="${large ? 16 : 13}">${h(text)}</text></g>`;
  }
  const focus = coords[active];
  return `<svg class="route-map" viewBox="0 0 ${w} ${hgt}" aria-hidden="true">
 <rect width="${w}" height="${hgt}" fill="#f2f6f9"/>
 <path stroke="#dbe6ef" stroke-width=".8" d="${grid}"/>
 <g stroke-linecap="round" stroke-linejoin="round" fill="none">${paths}</g>
 ${circles}${captions}
 ${focus ? `<circle cx="${focus[0]}" cy="${focus[1]}" r="19" fill="none" stroke="#065bbb" stroke-width="3"/>` : ''}
 <g fill="#415874" font-size="11" font-weight="650">
 <path d="M${w - 18} 7l-6 14 6-4 6 4z"/><text x="${w - 18}" y="32" text-anchor="middle">${t('S', 'N')}</text>
 <text x="12" y="${hgt - 15}">${unit >= 1000 ? unit / 1000 + ' km' : unit + ' m'}</text>
 <path d="M12 ${hgt - 12}v4h${unit * k}v-4" stroke="#415874" stroke-width="1.6" fill="none"/>
 </g></svg>`;
}
