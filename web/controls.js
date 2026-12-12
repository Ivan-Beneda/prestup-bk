import { h, t, shortDate } from './display.js';
import { panel } from './shell.js';
import { search } from './places.js';
import { local } from './clock.js';
import { icon } from './icons.js';

export function recommended(view) {
  const today = local().date;
  const available = view.dates.filter((d) => view.feeds.every((f) => f.dates.includes(d)));
  const dates = available.length ? available : view.dates;
  const date = dates.find((d) => d >= today) ?? dates.at(-1);
  const real = view.feeds[0].id !== 'demo';
  const trips = real
    ? [
        ['Stupava, Centrum', 'Bratislava, Most SNP', '07:00'],
        ['Pezinok, Radničné námestie', 'Bratislava, Hlavná stanica', '07:00'],
        ['Malacky, Žel. stanica', 'Bratislava, Patrónka', '07:00'],
        ['Senec, Aut. stanica', 'Bratislava, Letisko / Airport', '07:00'],
        ['Šamorín, Aut. stanica', 'Bratislava, Autobusová stanica', '07:00'],
        ['Bratislava, Hlavná stanica', 'Bratislava, Letisko / Airport', '07:00'],
        ['Bratislava, Autobusová stanica', 'Senec, Aut. stanica', '17:00'],
        ['Bratislava, Hlavná stanica', 'Bratislava, Patrónka', '23:30'],
      ]
    : [
        ['Javorové, Námestie', 'Brehov, Hlavná stanica', '07:00'],
        ['Brehov, Hlavná stanica', 'Javorové, Námestie', '16:00'],
        ['Javorové, Škola', 'Brehov, Botanická záhrada', '07:00'],
        ['Modrý Háj, Park', 'Brehov, Divadlo', '08:00'],
        ['Javorové, Námestie', 'Brehov, Hlavná stanica', '00:00'],
      ];
  const examples = [];
  for (const [x, y, time] of trips) {
    const from = view.places.find((p) => p.title === x)?.id,
      to = view.places.find((p) => p.title === y)?.id;
    if (from !== undefined && to !== undefined)
      examples.push({ from, to, time, date, changes: 2, minutes: 3 });
  }
  if (!examples.length) examples.push({ from: 0, to: 1, time: '07:00', date, minutes: 3, changes: 2 });
  return examples;
}

export function examplesPanel(state) {
  const { examples, view } = state;
  const options = examples.map(
    ({ from, to, time }, i) => `<li><button data-example="${i}">
  <span>${time}</span>
  <div>${h(view.places[from].title)} ${icon('arrow')} ${h(view.places[to].title)}</div>
 </button></li>`
  );
  const label = state.official
    ? t('Plánované odchody', 'Scheduled departures')
    : t('Vymyslené ukážkové trasy', 'Fictional practice trips');
  return panel(
    t('Príklady trás', 'Example trips'),
    `<p>${label} · ${shortDate(examples[0].date)}</p>
  <ul class="example-list">${options.join('')}</ul>`
  );
}

function scope(p) {
  if (p.sources.includes('demo')) return t('Ukážka', 'Demo');
  const names = [];
  if (p.sources.includes('region')) names.push(t('Región', 'Region'));
  if (p.sources.includes('city')) names.push(t('MHD', 'City'));
  return names.join(' + ');
}

export function combobox(id, state, onEdit) {
  const input = document.getElementById(id);
  const list = document.getElementById(id + '-options');
  let position = -1,
    matches = [],
    selected = null,
    typed = false;
  const close = () => {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    position = -1;
  };
  const set = (p) => {
    selected = p;
    input.value = p.title;
    input.title = p.title;
    input.scrollLeft = 0;
    input.removeAttribute('aria-invalid');
    typed = false;
    close();
  };
  const indicate = () => {
    for (const [i, row] of [...list.children].entries())
      row.setAttribute('aria-selected', String(i === position));
    if (position < 0) input.removeAttribute('aria-activedescendant');
    else {
      const row = list.children[position];
      input.setAttribute('aria-activedescendant', row.id);
      if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
      if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight)
        list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight;
    }
  };
  const show = () => {
    const text = typed ? input.value.trim() : '';
    const popular = new Set(state.examples.flatMap((ex) => [ex[id], ex[id === 'from' ? 'to' : 'from']]));
    matches = text ? search(state.index, text, 12) : [...popular].map((k) => state.view.places[k]);
    list.innerHTML = matches.length
      ? matches
          .map(
            (p, i) =>
              `<div role="option" aria-selected="false" id="${id}-option-${i}" data-choice="${i}"><strong>${h(p.title)}</strong><small>${scope(p)}</small></div>`
          )
          .join('')
      : `<div role="option" aria-disabled="true">${t('Zastávka sa nenašla.', 'No matching stops.')}</div>`;
    position = -1;
    list.hidden = false;
    list.scrollTop = 0;
    input.setAttribute('aria-expanded', 'true');
    input.removeAttribute('aria-activedescendant');
  };
  const accept = (p) => {
    if (!p) return;
    set(p);
    onEdit();
  };
  input.addEventListener('focus', () => {
    input.select();
    show();
  });
  input.addEventListener('click', () => {
    if (list.hidden) show();
  });
  input.addEventListener('input', () => {
    typed = true;
    input.title = '';
    input.removeAttribute('aria-invalid');
    onEdit();
    show();
  });
  input.addEventListener('blur', () => {
    close();
    input.scrollLeft = 0;
    if (typed && input.value.trim()) {
      const exact = matches.find((p) => p.title === input.value.trim());
      if (exact) set(exact);
      else if (matches.length === 1) set(matches[0]);
    }
  });
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (selected) set(selected);
      else close();
      onEdit();
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (list.hidden) show();
      if (matches.length) {
        position =
          e.key === 'ArrowDown'
            ? (position + 1) % matches.length
            : position <= 0
              ? matches.length - 1
              : position - 1;
        indicate();
      }
      return;
    }
    if (e.key === 'Enter' && (typed || position >= 0) && !list.hidden) {
      e.preventDefault();
      accept(matches[Math.max(0, position)]);
    }
    if (e.key === 'Tab' && position >= 0) accept(matches[position]);
  });
  list.addEventListener('mousedown', (e) => e.preventDefault());
  list.addEventListener('click', (e) => {
    const option = e.target.closest('[data-choice]');
    if (option) accept(matches[Number(option.dataset.choice)]);
  });
  return { set, close, get: () => (typed ? null : selected) };
}
