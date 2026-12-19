import { laterQuery, readiness } from './changes.js';
import { local, wallTimes } from './clock.js';
import { indexPlaces } from './places.js';
import { about, attribution, coverageNotices, shell, sourceBar } from './shell.js';
import { connections, detail, expandedMap, pageSize } from './results.js';
import { combobox, examplesPanel, recommended } from './controls.js';
import { diagram } from './diagram.js';
import { lang, setLanguage, t } from './display.js';

const $ = (selector) => document.querySelector(selector);
const app = $('#app');
const state = {
  view: null,
  index: [],
  query: null,
  examples: [],
  official: false,
  phase: null,
  failures: [],
  refreshFailed: false,
  result: null,
  page: 0,
  picked: 0,
  recovery: null,
  token: 0,
  dirty: false,
};
let fields, worker, pending, dialog, inline;
let scrollAfter = false;

function report() {
  if (window.parent !== window)
    window.parent.postMessage(
      {
        kind: 'lab-height',
        value: Math.ceil(app.getBoundingClientRect().height),
      },
      location.origin
    );
}
function ready() {
  document.body.dataset.ready = 'true';
  report();
}
function announce(text) {
  $('#live').textContent = text;
}
function jump(node) {
  if (!node) return;
  node.focus({ preventScroll: true });
  node.scrollIntoView({ block: 'start', behavior: 'instant' });
}
function issue(text, target) {
  const p = $('#issue');
  p.textContent = text;
  p.hidden = !text;
  if (text && target) {
    target.setAttribute('aria-invalid', 'true');
    target.focus();
  }
}
function source() {
  $('#source').className = state.phase ? 'fetching' : state.official ? 'real' : 'demo';
  $('#source').innerHTML = sourceBar(state);
  $('#attribution').innerHTML = attribution(state.view);
  $('#controls').disabled = !state.view || !!state.phase;
}
// The main form stays editable while exploring a missed connection. A return
// restores the original result, including pagination, without replacing a draft.
function formQuery() {
  return state.recovery?.query ?? state.query;
}
function edit() {
  issue('');
  const form = formQuery();
  const dirty =
    form &&
    (fields.from.get()?.id !== form.from ||
      fields.to.get()?.id !== form.to ||
      ['date', 'time', 'changes', 'minutes'].some((k) => $('#' + k).value !== String(form[k])));
  state.dirty = !!dirty;
  notices();
}
function notices() {
  $('#notices').innerHTML =
    (state.dirty
      ? `<div class="edited">${t('Zobrazené spojenia sú z predošlého hľadania.', 'Shown journeys are from your previous search.')}
 <button data-action="run">${t('Aktualizovať výsledky', 'Update results')}</button></div>`
      : '') + (state.view && state.query ? coverageNotices(state.view, state.query.date) : '');
  $('#minutes').disabled = $('#changes').value === '0';
}
function fieldValues() {
  const from = fields.from.get()?.id,
    to = fields.to.get()?.id;
  return {
    from,
    to,
    date: $('#date').value,
    time: $('#time').value,
    changes: Number($('#changes').value),
    minutes: Number($('#minutes').value),
  };
}
function put(query) {
  const places = state.view.places;
  fields.from.set(places[query.from]);
  fields.to.set(places[query.to]);
  const dates = state.view.dates;
  $('#date').min = dates[0];
  $('#date').max = state.view.lastSearchDate;
  for (const key of ['date', 'time', 'changes', 'minutes']) {
    $('#' + key).value = query[key];
    $('#' + key).removeAttribute('aria-invalid');
  }
}
function bind() {
  setLanguage(lang);
  app.innerHTML = shell();
  dialog = $('#modal');
  fields = { from: combobox('from', state, edit), to: combobox('to', state, edit) };
  $('#search').addEventListener('submit', (e) => {
    e.preventDefault();
    searchNow();
  });
  for (const key of ['date', 'time', 'changes', 'minutes']) {
    $('#' + key).addEventListener('input', (e) => {
      e.target.removeAttribute('aria-invalid');
      edit();
    });
  }
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (
      event.clientX < r.left ||
      event.clientX > r.right ||
      event.clientY < r.top ||
      event.clientY > r.bottom
    )
      dialog.close();
  });
  source();
  if (state.query) {
    put(formQuery());
    notices();
    if (state.result) render();
    else loading();
  }
}

function loading() {
  $('#connections').setAttribute('aria-busy', 'true');
  $('#connections').innerHTML = `<p class="loading">${t('Hľadám spojenia…', 'Finding journeys…')}</p>`;
}
function render() {
  $('#connections').removeAttribute('aria-busy');
  $('#connections').innerHTML = connections(state);
  document.body.dataset.mode = state.official ? 'official' : 'demo';
  ready();
}
function displayResult(data) {
  if (data.token !== state.token) return;
  if (data.kind === 'failure') {
    $('#connections').removeAttribute('aria-busy');
    $('#connections').innerHTML =
      `<p class="loading" role="alert">${t('Spojenie sa nepodarilo vypočítať. Skúste inú trasu.', 'Unable to plan the journey. Try another route.')}</p>` +
      (state.recovery ? '<button data-action="restore" class="text-btn">' +
        t('Späť na pôvodnú cestu', 'Back to original journey') + '</button>' : '');
    ready();
    return;
  }
  state.result = data.result;
  state.page = 0;
  state.picked = 0;
  render();
  const count = state.result.journeys.length;
  announce(
    count
      ? t('Počet zobrazených spojení ', 'Journeys shown ') + count
      : t('Spojenie sa nenašlo.', 'No journey found.')
  );
  if (state.recovery && !scrollAfter)
    $('[data-ready-in="' + state.recovery.extra + '"]')?.focus({ preventScroll: true });
  else if (scrollAfter) jump($('#connections'));
  scrollAfter = false;
}
function route(query, reveal = false, recovery = null) {
  state.recovery = recovery;
  state.query = { ...query };
  state.result = null;
  state.token++;
  if (!recovery) {
    state.dirty = false;
    issue('');
    put(query);
  }
  notices();
  loading();
  scrollAfter = reveal;
  if (inline) {
    const result = inline(query);
    displayResult({ kind: 'result', token: state.token, result });
    return;
  }
  worker.postMessage({ kind: 'plan', token: state.token, query });
}
function continueFrom(index, extra = 0) {
  if (!state.result || state.phase || !readiness.includes(extra)) return;
  const { query, result, picked, page } = state;
  const saved = state.recovery ?? {
    query, result, picked, page, index,
    opened: [...document.querySelectorAll('.middle')].map(node => node.open),
  };
  const leg = saved.result.journeys[saved.picked]?.legs[saved.index];
  if (!leg?.change || leg.change.through) return;
  route(laterQuery(saved, extra), !state.recovery, { ...saved, extra });
}
function restoreJourney() {
  if (!state.recovery) return;
  const { query, result, picked, page, index, opened } = state.recovery;
  Object.assign(state, { query, result, picked, page, recovery: null });
  state.token++;
  notices();
  render();
  document.querySelectorAll('.middle').forEach((node, i) => { node.open = opened[i]; });
  const button = $('[data-later="' + index + '"]');
  button?.focus({ preventScroll: true });
  button?.scrollIntoView({ block: 'center' });
  announce($('#ride-title').textContent);
}
function searchNow(instant) {
  if (!state.view || state.phase) return;
  const q = fieldValues();
  if (q.from === undefined || q.to === undefined)
    return issue(
      t('Vyberte zastávku zo zoznamu.', 'Select a stop from the list.'),
      q.from === undefined ? $('#from') : $('#to')
    );
  if (q.from === q.to) return issue(t('Zvoľte dve rôzne zastávky.', 'Choose two different stops.'), $('#to'));
  if (!q.date || q.date < state.view.dates[0] || q.date > state.view.lastSearchDate)
    return issue(
      t('Dátum je mimo dostupného obdobia poriadku.', 'Date is outside the available timetable.'),
      $('#date')
    );
  if (!q.time) return issue(t('Doplňte čas odchodu.', 'Enter a departure time.'), $('#time'));
  if (!wallTimes(q.date, q.time).length)
    return issue(
      t(
        'Tento čas pri jarnej zmene času nenastane. Vyberte iný.',
        'That time is skipped when clocks move forward. Choose another.'
      ),
      $('#time')
    );
  fields.from.close();
  fields.to.close();
  if (instant !== undefined) q.instant = instant;
  route(q, matchMedia('(max-width: 860px)').matches);
}

function currentMinute() {
  const instant = Math.ceil(Date.now() / 60000) * 60;
  return { ...local(instant), instant };
}
function install(view, official, failures) {
  const previous = state.view?.places;
  const old = formQuery();
  const examples = recommended(view);
  let initial = examples[0];
  const now = currentMinute();
  if (official && initial.date === now.date) initial = { ...initial, time: now.time, instant: now.instant };
  const keepDate =
    old && (view.dates.includes(old.date) || (old.date > view.dates.at(-1) && old.date <= view.lastSearchDate));
  if (official && state.official && previous && keepDate) {
    const from = view.places.find((p) => p.title === previous[old.from].title);
    const to = view.places.find((p) => p.title === previous[old.to].title);
    if (from && to && from.id !== to.id) initial = { ...old, from: from.id, to: to.id };
  }
  Object.assign(state, {
    view,
    index: indexPlaces(view.places),
    examples,
    official,
    failures,
    phase: null,
    refreshFailed: false,
  });
  source();
  route(initial);
}
function cancelLoading(failures = []) {
  pending?.terminate();
  pending = null;
  state.phase = null;
  state.failures = failures;
  state.refreshFailed = state.official && failures.length > 0;
  source();
  if (state.official) $('#source [data-action="official"]')?.focus({ preventScroll: true });
  ready();
}
async function fallback() {
  const [{ demo }, { createNetwork }, { plan }] = await Promise.all([
    import('./demo.js'),
    import('./places.js'),
    import('./planner.js'),
  ]);
  const network = createNetwork([await demo()]);
  inline = (query) => plan(network, query);
  install(network.view, false, []);
}
function load(official = false) {
  if (pending) return;
  if (official) {
    state.phase = { id: 'region', phase: 'network' };
    source();
    $('#source [data-action="cancel"]').focus({ preventScroll: true });
  }
  function fail(failures) {
    if (!state.view) {
      pending?.terminate();
      pending = null;
      fallback();
      return;
    }
    cancelLoading(
      failures || [
        { id: 'region', reason: 'reading' },
        { id: 'city', reason: 'reading' },
      ]
    );
  }
  try {
    const fresh = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    pending = fresh;
    fresh.onerror = () => {
      if (pending === fresh) fail();
      else if (worker === fresh) {
        displayResult({ kind: 'failure', token: state.token });
      }
    };
    fresh.onmessage = ({ data }) => {
      if (fresh === worker) {
        displayResult(data);
        return;
      }
      if (fresh !== pending) return;
      if (data.kind === 'progress') {
        const out = $('.transfer-progress');
        if (out) {
          out.hidden = false;
          out.textContent =
            data.total > 0
              ? Math.min(100, Math.floor((data.size / data.total) * 100)) + '%'
              : (data.size / 1e6).toFixed(1) + ' MB';
        }
      } else if (data.kind === 'phase') {
        state.phase = data;
        const wasFocused = document.activeElement?.dataset.action === 'cancel';
        source();
        if (wasFocused) $('#source [data-action="cancel"]').focus({ preventScroll: true });
        announce($('#source strong').textContent);
      } else if (data.kind === 'timetable') {
        pending = null;
        worker?.terminate();
        worker = fresh;
        inline = null;
        install(data.view, official, data.failures);
      } else fail(data.failures);
    };
    fresh.postMessage({ kind: 'initialise', official });
  } catch {
    fail();
  }
}

// Content-height embeds can be taller than the parent viewport. Keep a
// native modal centered within the actually visible part of the frame.
function alignModal(reveal = false) {
  const frame = window.frameElement;
  if (!frame || !dialog.open) return;
  const viewport = window.parent.innerHeight;
  let bounds = frame.getBoundingClientRect();
  const target = Math.min(viewport - 30, innerHeight - 30, dialog.scrollHeight);
  if (reveal) {
    const above = Math.max(0, bounds.top + target + 16 - viewport);
    const below = Math.max(0, target + 16 - bounds.bottom);
    if (above || below) {
      window.parent.scrollBy({ top: above - below, behavior: 'instant' });
      bounds = frame.getBoundingClientRect();
    }
  }
  const first = Math.max(0, -bounds.top),
    last = Math.min(innerHeight, viewport - bounds.top);
  const room = Math.max(180, last - first - 24);
  dialog.style.maxHeight = Math.min(innerHeight - 24, room) + 'px';
  dialog.style.margin = '0 auto';
  dialog.style.inset =
    Math.max(8, Math.min(innerHeight - dialog.offsetHeight - 8, (first + last - dialog.offsetHeight) / 2)) +
    'px 0 auto';
}
function openDialog(kind) {
  fields.from.close();
  fields.to.close();
  dialog.className = kind;
  dialog.innerHTML =
    kind === 'examples'
      ? examplesPanel(state)
      : kind === 'map'
        ? expandedMap(state)
        : about(state.view, kind === 'coverage');
  dialog.showModal();
  dialog.scrollTop = 0;
  alignModal(true);
}
function pick(index) {
  if (index < 0 || index >= state.result.journeys.length) return;
  state.picked = index;
  for (const node of document.querySelectorAll('[data-pick]'))
    node.setAttribute('aria-pressed', String(Number(node.dataset.pick) === index));
  $('#ride').innerHTML = detail(state);
  const label = $('#ride-title').textContent;
  announce(label);
  if (matchMedia('(max-width: 860px)').matches) jump($('#ride'));
}
function page(delta, button) {
  const n = state.page + delta;
  if (n < 0 || n * pageSize >= state.result.journeys.length) return;
  state.page = n;
  state.picked = n * pageSize;
  render();
  const target = $('[data-action="' + button + '"]');
  (target?.disabled ? $('#alternatives-title') : target)?.focus({ preventScroll: true });
  announce(t('Strana ', 'Page ') + (n + 1));
}
function moveWindow(delta) {
  const instant = state.result.start + delta * (state.result.firstEnd - state.result.start);
  const { date, time } = local(instant);
  route({ ...state.query, date, time, instant }, true);
}
function selectPoint(button) {
  const journey = state.result.journeys[state.picked];
  const index = Number(button.dataset.point);
  const stop = journey.legs.flatMap((leg) => leg.stops)[index];
  for (const item of dialog.querySelectorAll('[data-point]'))
    item.setAttribute('aria-pressed', String(item === button));
  $('#map-view').innerHTML = diagram(journey, true, index);
  $('#map-legend').textContent =
    stop.name + (stop.platform ? ' · ' + t('nástupište ', 'platform ') + stop.platform : '');
}
function language(next) {
  if (next === lang) return;
  const previous = state.view ? fieldValues() : null;
  const url = new URL(location.href);
  url.searchParams.set('lang', next);
  history.replaceState(null, '', url);
  setLanguage(next);
  bind();
  if (previous && previous.from !== undefined && previous.to !== undefined) {
    put(previous);
    edit();
  }
  $('[data-lang="' + lang + '"]').focus({ preventScroll: true });
}
app.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button || button.disabled) return;
  const data = button.dataset;
  if (data.lang) return language(data.lang);
  if (data.later !== undefined) return continueFrom(Number(data.later));
  if (data.readyIn !== undefined) return continueFrom(null, Number(data.readyIn));
  if (data.pick !== undefined) return pick(Number(data.pick));
  if (data.point !== undefined) return selectPoint(button);
  if (data.example !== undefined) {
    dialog.close();
    route(state.examples[Number(data.example)], true);
    return;
  }
  switch (data.action) {
    case 'about':
    case 'coverage':
    case 'examples':
    case 'map':
      openDialog(data.action);
      break;
    case 'close':
      dialog.close();
      break;
    case 'cancel':
      cancelLoading();
      break;
    case 'official':
      load(true);
      break;
    case 'demo':
      load(false);
      break;
    case 'run':
      searchNow();
      break;
    case 'swap': {
      const a = fields.from.get(),
        b = fields.to.get();
      if (a && b) {
        fields.from.set(b);
        fields.to.set(a);
        edit();
      }
      searchNow();
      break;
    }
    case 'now': {
      const now = currentMinute();
      $('#date').value = now.date;
      $('#time').value = now.time;
      edit();
      searchNow(now.instant);
      break;
    }
    case 'prev-page':
      page(-1, data.action);
      break;
    case 'next-page':
      page(1, data.action);
      break;
    case 'prev-window':
      moveWindow(-1);
      break;
    case 'next-window':
      moveWindow(1);
      break;
    case 'print':
      window.print();
      break;
    case 'restore':
      restoreJourney();
      break;
    case 'back-results':
      jump($('[data-pick="' + state.picked + '"]') ?? $('#connections'));
      break;
  }
});
bind();
new ResizeObserver(report).observe(app);
window.addEventListener('resize', () => {
  report();
  alignModal();
});
window.addEventListener('load', report);
if (window.frameElement) {
  let scheduled = false;
  const update = () => {
    if (dialog.open && !scheduled) {
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        alignModal();
      });
    }
  };
  window.parent.addEventListener('scroll', update, { passive: true });
  window.parent.addEventListener('resize', update);
  window.addEventListener(
    'pagehide',
    () => {
      window.parent.removeEventListener('scroll', update);
      window.parent.removeEventListener('resize', update);
    },
    { once: true }
  );
}
load();
