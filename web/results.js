import { readiness, timing } from './changes.js';
import { local, wallTimes } from './clock.js';
import { diagram } from './diagram.js';
import { icon } from './icons.js';
import { panel } from './shell.js';
import {
  badge,
  changeCount,
  clock,
  dayLabel,
  duration,
  h,
  lineClass,
  occurrence,
  shortDate,
  sourceName,
  t,
} from './display.js';

export const pageSize = 4;
const platform = (p) =>
  p.platform
    ? `<span class="platform"><span class="sr">${t('Nástupište', 'Platform')} </span><span class="platform-tag" aria-hidden="true">${t('nást.', 'plat.')} </span>${h(p.platform)}</span>`
    : '';
const span = (result, date) => clock(result.start, date) + ' – ' + clock(result.firstEnd, date);
const tripTimes = (trip, date) =>
  `<span class="times">${clock(trip.departure, date)}${icon('arrow')}${clock(trip.arrival, date)}</span>`;
const controls = (action, glyph, text, disabled = false) =>
  `<button data-action="${action}" aria-label="${text}" title="${text}" ${disabled ? 'disabled' : ''}>${icon(glyph)}</button>`;

function options(trip, date, index, selected) {
  const service = trip.legs
    .map((l, i) => (i ? icon(l.change.through ? 'arrow' : 'forward') : '') + badge(l.line, i))
    .join('');
  return `<li><button class="option" data-pick="${index}" aria-pressed="${selected}" aria-controls="ride">
  <span class="pair">${tripTimes(trip, date)}<span class="duration">${duration(trip.arrival - trip.departure)}</span></span>
  <span class="pair"><span class="codes">${service}</span><span class="transfers">${changeCount(trip.changes)}</span></span>
 </button></li>`;
}

function paging(state) {
  const { result, page } = state;
  const max = Math.ceil(result.journeys.length / pageSize);
  if (max <= 1) return '';
  return `<div class="pager">
  ${controls('prev-page', 'back', t('Predošlé výsledky', 'Previous results'), page === 0)}
  <span>${page + 1} / ${max}</span>
  ${controls('next-page', 'forward', t('Ďalšie výsledky', 'Next results'), page + 1 === max)}
 </div>`;
}

function windowControls(state) {
  if (state.recovery) return '';
  const { view, result } = state;
  const canBack = local(result.start - 21600).date >= view.dates[0];
  const canGo =
    local(result.firstEnd).date <= view.dates.at(-1) ||
    view.feeds.some((f) => f.overnightUntil !== null && result.firstEnd <= f.overnightUntil);
  return `<div class="windows">
  <button data-action="prev-window" ${canBack ? '' : 'disabled'}>${icon('back')}${t('O 6 h skôr', '6 h earlier')}</button>
  <button data-action="next-window" ${canGo ? '' : 'disabled'}>${t('O 6 h neskôr', '6 h later')}${icon('forward')}</button>
 </div>`;
}

function clockNote(result, until) {
  // A search and its journeys span at most ten hours, across at most two dates.
  const dates = new Set([local(result.start).date, local(until).date]);
  for (const date of dates) {
    const [early, late] = wallTimes(date, '02:00');
    if (late === undefined || result.start >= late + 3600 || until < early) continue;
    const legend = t(
      'Pri zmene času označuje A prvú hodinu od 02:00 (UTC+2) a B druhú (UTC+1).',
      'When clocks go back, A marks the first 02:00 hour (UTC+2) and B the second (UTC+1).'
    );
    if (!result.repeatedHour) return legend;
    const start = occurrence(result.start) === 'B'
      ? t('Hľadáme od druhého výskytu zvoleného času.', 'Results start at the second occurrence.')
      : t('Hľadáme od prvého výskytu zvoleného času.', 'Results start at the first occurrence.');
    return start + ' ' + legend;
  }
  return '';
}

export function connections(state) {
  const { result, page, picked, query } = state;
  const date = query.date;
  const note = clockNote(result, Math.max(result.firstEnd, ...result.journeys.map((j) => j.arrival)));
  const repeated = recoveryHeader(state) + (note
    ? `<div class="coverage-warning" role="status">${icon('alert')}${note}</div>`
    : '');
  // The strict search begins one second later. Show the real departure to the
  // traveller, with an explicit exclusive start, not a fictional 07:28:01.
  const range = state.recovery?.extra === 0
    ? t('po ', 'after ') + clock(result.start - 1, date) + ' – ' + clock(result.firstEnd - 1, date)
    : span(result, date);
  const top = `<div class="result-meta">${dayLabel(date)} <span>·</span> ${range}</div>`;
  if (!result.journeys.length) {
    return (
      repeated +
      `<div class="empty">
   <h2 tabindex="-1">${t('V tomto čase sme nenašli spojenie', 'No journey found in this time window')}</h2>
   ${top}
   <p>${state.recovery
     ? t('Z tohto miesta už v ďalších šiestich hodinách nevyšlo žiadne spojenie. Vráťte sa na pôvodnú cestu alebo vyhľadajte spojenie zo všetkých nástupíšť.', 'No onward service was found from this point in the next six hours. Return to your journey or search all boarding points.')
     : t('Skúste iný čas alebo povoľte viac prestupov. Hľadáme cesty do 4 hodín a najviac s dvoma prestupmi. Vlaky nie sú zahrnuté.', 'Try another time or allow more changes. We consider journeys up to 4 hours with at most two changes. Trains are not included.')}</p>
   ${windowControls(state)}
   <button class="text-btn" data-action="examples">${icon('list')}${t('Vyskúšať inú trasu', 'Try a different route')}</button>
  </div>`
    );
  }
  const list = result.journeys
    .slice(page * pageSize, page * pageSize + pageSize)
    .map((trip, i) => {
      const index = i + page * pageSize;
      return options(trip, date, index, picked === index);
    })
    .join('');
  const heading = state.recovery ? t('Ďalšie spoje', 'Later departures') : t('Spojenia', 'Journeys');
  return (
    repeated +
    `<div class="columns">
 <section class="alternatives" aria-labelledby="alternatives-title">
  <div class="results-head"><div><h2 id="alternatives-title" tabindex="-1">${heading}</h2>${top}</div>${paging(state)}</div>
  <ol class="options-list" start="${page * pageSize + 1}">${list}</ol>
  ${result.total > 60 ? '<p class="limit">' + t('Prvých 60 možností podľa času príchodu.', 'First 60 options by arrival time.') + '</p>' : ''}
  ${windowControls(state)}
 </section>
 <section class="ride" id="ride" aria-labelledby="ride-title" tabindex="-1">${detail(state)}</section>
 </div>`
  );
}

function stopRow(p, time, date, mark) {
  return `<div class="stop-row"><span class="stamp">${clock(time, date)}</span>
  <span class="dot" aria-hidden="true">${mark}</span>
  <div class="stop-name">${h(p.name)} ${platform(p)}</div></div>`;
}

function stopsBetween(leg, date) {
  const middle = leg.stops.slice(1, -1);
  if (!middle.length) return '';
  const n = middle.length;
  const suffix =
    n === 1
      ? t('medzizastávka', 'intermediate stop')
      : n < 5
        ? t('medzizastávky', 'intermediate stops')
        : t('medzizastávok', 'intermediate stops');
  return `<details class="middle"><summary>${n} ${suffix} ${icon('down')}</summary>
  <ol>${middle.map((s) => `<li>${clock(s.dep, date)}<span>${h(s.name)} ${platform(s)}</span></li>`).join('')}</ol>
 </details>`;
}

function transferTimes(journey, index, state, number) {
  const { wait, walk, buffer, spare, point } = timing(journey, index, state.query.minutes);
  const metres = journey.legs[index].change.metres;
  const scale = 100 / wait;
  const parts = [
    ['foot', walk, t('Presun', 'Walk')],
    ['margin', buffer, t('Rezerva', 'Buffer')],
    ['left', spare, t('Navyše', 'Spare')],
  ];
  let cursor = 0;
  const bars = parts.map(([kind, seconds]) => {
    const rect = `<rect class="${kind}" x="${cursor}" width="${seconds * scale}" height="6"/>`;
    cursor += seconds * scale;
    return rect;
  }).join('');
  const key = parts.map(([kind, seconds, title]) =>
    `<span class="${kind}">${title} <b>${seconds ? duration(seconds) : '0 min'}</b></span>`
  ).join('');
  const action = state.recovery || point.place === state.query.to ? '' :
    `<button data-later="${index}" aria-label="${t('Ďalší spoj zo zastávky', 'Later departures from')} ${h(point.name)} ${h(point.platform)}">${t('Ďalší spoj', 'Later departures')}${icon('forward')}</button>`;
  return `<div class="walk">${icon('walk')}<div class="interchange">
    <strong>${t('Prestup', 'Change')} ${number} · ${duration(wait)}</strong>
    <span>${metres} m ${t('vzdušne', 'straight line')}</span>
    <svg aria-hidden="true" viewBox="0 0 100 6" preserveAspectRatio="none">${bars}</svg>
    <div class="change-key">${key}</div>
    ${action}</div></div>`;
}

function recoveryHeader(state) {
  if (!state.recovery) return '';
  const { result, picked, index, extra, query } = state.recovery;
  const leg = result.journeys[picked].legs[index];
  const point = leg.stops[0];
  const choose = readiness.map(n =>
    `<button data-ready-in="${n}" aria-pressed="${n === extra}">${n ? '+' + n + ' min' : t('Hneď', 'Now')}</button>`
  ).join('');
  return `<section class="recovery" aria-labelledby="recovery-title">
    <div>
      <button class="restore" data-action="restore">${icon('back')}${t('Späť na pôvodnú cestu', 'Back to original journey')}</button>
      <h2 id="recovery-title">${h(point.name)} ${platform(point)}</h2>
      <p>${t('Po zmeškaní spoja', 'After missing')} <b>${h(leg.line.code)} · ${clock(point.dep, query.date)}</b>
      · ${t('iba z tohto miesta nástupu', 'only from this boarding point')}</p>
    </div>
    <div role="group" aria-labelledby="ready-at" class="ready-in">
      <b id="ready-at">${t('Kedy budete na nástupišti?', 'When will you be at the stop?')}</b>
      <div>${choose}</div>
      <small>${t('Čas od zmeškaného odchodu podľa poriadku.', 'Time after the missed scheduled departure.')}</small>
    </div>
  </section>`;
}
function legView(leg, index, journey, date, number, state) {
  const first = leg.stops[0],
    last = leg.stops.at(-1),
    prev = journey.legs[index - 1],
    next = journey.legs[index + 1];
  let interchange = '';
  if (prev) {
    const passage = leg.change;
    const before = prev.stops.at(-1);
    const wait = first.dep - before.arr;
    if (passage.through) {
      interchange = `<div class="walk through">${icon('arrow')}<div><strong>${t('Zostaňte vo vozidle', 'Stay on board')}</strong>
    ${wait > 0 ? ' · ' + duration(wait) : ''}</div></div>`;
    } else {
      interchange = transferTimes(journey, index, state, number);
    }
  }
  const boarding = first === last ? '' : stopRow(first, first.dep, date, index === 0 ? 'A' : '');
  const destination = stopRow(last, last.arr, date, next ? '' : 'B');
  return `<li class="segment">${interchange}<div class="leg ${lineClass(index)}">
  ${boarding}
  <div class="ride-line">
   <div class="line-summary">${badge(leg.line, index)}
    <span>${t('smer', 'towards')} <strong>${h(leg.head)}</strong></span></div>
   <div class="segment-extra">${duration(last.arr - first.dep)}${stopsBetween(leg, date)}</div>
  </div>
  ${destination}
 </div></li>`;
}

export function detail(state) {
  const { result, query, picked, official, view } = state;
  const journey = result.journeys[picked],
    date = query.date;
  let n = 0;
  const timeline = journey.legs
    .map((leg, i) => {
      if (leg.change && !leg.change.through) n++;
      return legView(leg, i, journey, date, n, state);
    })
    .join('');
  const note = official
    ? journey.legs.every((l) => l.line.type === 0)
      ? t('Električky zastavujú na všetkých zastávkach linky.', 'Trams serve all stops on the line.')
      : t(
          'Autobusy a trolejbusy zastavujú na znamenie. Pred výstupom stlačte tlačidlo.',
          'Buses and trolleybuses serve request stops. Press the stop button before alighting.'
        )
    : t('Ukážková trasa s vymyslenými zastávkami a časmi.', 'Demo journey with fictional stops and times.');
  const feeds = view.feeds.filter((f) => journey.legs.some((l) => l.line.source === f.id));
  const cityCredit = feeds.some((f) => f.id === 'city')
    ? `<br>${t('Spracované údaje MHD', 'Adapted city schedules')} · Dopravný podnik Bratislava, a. s. · CC BY 4.0<br>https://creativecommons.org/licenses/by/4.0/`
    : '';
  const printed = official
    ? `<strong>IDS BK · ${t('plánované časy bez údajov o meškaní', 'scheduled times without live delay information')}</strong>
  ${feeds.map((f) => sourceName(f.id) + ' ' + shortDate(f.start) + ' – ' + shortDate(f.end)).join(' · ')}
  <br>${t('Stiahnuté', 'Downloaded')} ${shortDate(local(feeds[0].fetched).date)} · www.idsbk.sk/system/open-data/${cityCredit}`
    : `<strong>${t('UKÁŽKA · NEPLATÍ NA CESTOVANIE', 'DEMO · NOT FOR TRAVEL')}</strong>`;
  const change = clockNote(result, journey.arrival);
  const searchStamp = change ? `<p>${t('Odchod od', 'Depart from')} ${clock(result.start, date)} · ${change}</p>` : '';
  return `<div class="print-only print-header"><b>Prestup BK</b>${shortDate(date)} · ${t('miestny čas Bratislavy', 'Bratislava local time')}${searchStamp}<p>${printed}</p></div>
 <div class="detail-head">
  <div><h2 id="ride-title"><span class="sr">${t('Vybrané spojenie', 'Selected journey')} </span>${tripTimes(journey, date)}</h2>
  <div class="result-meta">${duration(journey.arrival - journey.departure)} <span>·</span> ${changeCount(journey.changes)}</div></div>
  <div class="detail-actions">
   <button data-action="map" class="view-map">${icon('map')}${t('Mapa', 'Map')}</button>
   <button data-action="print">${icon('print')}${t('Tlačiť', 'Print')}</button>
  </div>
 </div>
 <div class="detail-grid">
  <ol class="timeline">${timeline}</ol>
  <figure class="geo">
   <button data-action="map">${diagram(journey)}
    <span>${icon('map')}${t('Zväčšiť mapu', 'Expand map')}</span></button>
   <figcaption>${t('Čiary spájajú zastávky. Farby rozlišujú úseky cesty.', 'Lines connect stops. Colours distinguish journey legs.')}</figcaption>
  </figure>
 </div>
 <div class="ride-note">${icon('info')}<div>${note}
  ${journey.changes ? `<span>${t('Čas navyše ostane po odpočítaní odhadu presunu a rezervy. Spoj nemusí počkať.', 'Spare time excludes the estimated walk and your buffer. A connection may not wait.')}</span>` : ''}</div></div>
 <p class="print-only">${t('Nezávislý projekt. Pred cestou si overte spojenie u dopravcu. Písmená a čísla pri zastávkach označujú nástupištia.', 'Independent project. Verify the journey with the operator before travelling. Letters and numbers by stops indicate platforms.')}</p>
 ${state.recovery ? `<button class="text-btn on-return" data-action="restore">${icon('back')}${t('Späť na pôvodnú cestu', 'Back to original journey')}</button>` : ''}
 <button class="return-results" data-action="back-results">${icon('back')}${t('Späť na spojenia', 'Back to journeys')}</button>`;
}

export function expandedMap(state) {
  const journey = state.result.journeys[state.picked];
  let i = 0;
  const calls = journey.legs
    .map(
      (l, n) => `<li>
  <div class="map-line">${badge(l.line, n)} ${h(l.head)}</div>
  <ol>${l.stops
    .map(
      (p, j) => `<li><button data-point="${i++}" aria-pressed="false">
   ${clock(j === l.stops.length - 1 ? p.arr : p.dep, state.query.date)}
   <span>${h(p.name)} ${platform(p)}</span>
  </button></li>`
    )
    .join('')}</ol>
 </li>`
    )
    .join('');
  return panel(
    t('Schéma zastávok', 'Stop diagram'),
    `<div class="expanded">
  <div><div id="map-view">${diagram(journey, true)}</div>
   <div id="map-legend" aria-live="polite">${t('Zvoľte zastávku v zozname.', 'Select a stop in the list.')}</div></div>
  <ol class="map-list" tabindex="0" aria-label="${t('Zastávky na trase', 'Stops on this route')}">${calls}</ol></div>
  <p>${
    state.official
      ? t(
          'Spojnice bodov zo súborov IDS BK. Trasa vozidla po uliciach môže byť odlišná.',
          'Straight lines join stops from IDS BK files. The vehicle’s actual path may vary.'
        )
      : t(
          'Ide o ukážku. Názvy a polohy zastávok sú vymyslené.',
          'This is a demo. Stop names and locations are fictional.'
        )
  }</p>`
  );
}
