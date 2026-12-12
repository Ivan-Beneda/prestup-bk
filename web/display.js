import { local, wallTimes } from './clock.js';
import { icon } from './icons.js';
export let lang = new URLSearchParams(location.search).get('lang') === 'en' ? 'en' : 'sk';
export function setLanguage(next) {
  lang = next === 'en' ? 'en' : 'sk';
  document.documentElement.lang = lang;
  document.title = 'Prestup BK · ' + t('Bratislava a okolie', 'Bratislava region');
}
export const t = (sk, en) => (lang === 'en' ? en : sk);
export const h = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]
  );
export const shortDate = (date, year = true) =>
  new Intl.DateTimeFormat(t('sk-SK', 'en-GB'), {
    day: 'numeric',
    month: lang === 'sk' ? 'numeric' : 'short',
    year: year ? 'numeric' : undefined,
    timeZone: 'UTC',
  }).format(new Date(date + 'T12:00Z'));
export const dayLabel = (date) =>
  new Intl.DateTimeFormat(t('sk-SK', 'en-GB'), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(date + 'T12:00Z'));
export const duration = (seconds) => {
  if (seconds % 60 !== 0 && seconds > 0) {
    const mins = Math.floor(seconds / 60);
    return (mins ? mins + ' min ' : '') + (seconds % 60) + ' s';
  }
  const min = Math.round(seconds / 60);
  if (min < 1) return t('menej než 1 min', 'under 1 min');
  if (min < 60) return min + ' min';
  return Math.floor(min / 60) + ' h' + (min % 60 ? ' ' + (min % 60) + ' min' : '');
};
export function changeCount(n) {
  if (!n) return t('Bez prestupu', 'Direct');
  return n + ' ' + (n === 1 ? t('prestup', 'change') : t('prestupy', 'changes'));
}
export const sourceName = (id) =>
  id === 'region'
    ? t('Regionálne autobusy', 'Regional buses')
    : id === 'city'
      ? t('MHD Bratislava', 'Bratislava transit')
      : t('Ukážkový poriadok', 'Demo timetable');
// Bratislava repeats 02:00–02:59 when daylight saving ends. Both readings
// need distinct labels even when a trip starts outside the repeated hour.
export function occurrence(sec, stamp = local(sec)) {
  if (!stamp.time.startsWith('02:')) return '';
  const [, second] = wallTimes(stamp.date, stamp.time);
  return second === undefined ? '' : sec < second ? 'A' : 'B';
}

export const clock = (sec, date) => {
  const d = local(sec),
    extra = d.date > date ? ' +1' : d.date < date ? ' −1' : '',
    fold = occurrence(sec, d);
  const occurrenceLabel = fold === 'B'
    ? t('druhý výskyt', 'second occurrence')
    : t('prvý výskyt', 'first occurrence');
  const tag = fold
    ? `<sup aria-hidden="true">${fold}</sup><span class="sr"> ${occurrenceLabel}</span>`
    : '';
  return `<time datetime="${new Date(sec * 1000).toISOString()}" title="${shortDate(d.date)}">${d.time}${d.second === '00' ? '' : '<small>:' + d.second + '</small>'}${tag}${extra ? ' <sup>' + extra.trim() + '</sup>' : ''}</time>`;
};
export function mode(type) {
  return type === 0
    ? t('Električka', 'Tram')
    : type === 11
      ? t('Trolejbus', 'Trolleybus')
      : t('Autobus', 'Bus');
}
export const modeIcon = (type) => icon(type === 0 ? 'tram' : type === 11 ? 'trolley' : 'bus');
export const lineClass = (i) => 'line-' + (i % 4);
export const badge = (line, i) =>
  `<span class="badge ${lineClass(i)}"><span class="sr">${mode(line.type)} </span>${modeIcon(line.type)}${h(line.code)}</span>`;
export function link(url, title) {
  return `<a href="${h(url)}" target="_blank" rel="noopener noreferrer">${h(title)}${icon('external')}<span class="sr">${t('v novej karte', 'in new tab')}</span></a>`;
}
