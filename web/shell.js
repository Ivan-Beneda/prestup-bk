import { local } from './clock.js';
import { t, h, lang, sourceName, shortDate, occurrence, link } from './display.js';
import { publicLinks } from './sources.js';
import { icon } from './icons.js';

function stopInput(id) {
  const origin = id === 'from',
    label = origin ? t('Odkiaľ', 'From') : t('Kam', 'To');
  return `<div class="field place-field" data-field="${id}">
  <label for="${id}">${label}</label>
  <input id="${id}" type="search" role="combobox" aria-expanded="false" aria-haspopup="listbox" aria-autocomplete="list" aria-controls="${id}-options"
   autocomplete="off" autocapitalize="off" maxlength="140" spellcheck="false" required aria-describedby="hint"
   placeholder="${t('Obec alebo zastávka', 'Town or stop')}">
  <div class="field-icon">${icon(origin ? 'origin' : 'destination')}</div>
  <div class="options" id="${id}-options" role="listbox" aria-label="${label}" hidden></div>
 </div>`;
}
function dateInput(type, id, label) {
  return `<div class="field ${type}-field">
  <label for="${id}">${label}</label><input id="${id}" type="${type}" required>
  <div class="field-icon">${icon(type === 'time' ? 'clock' : 'calendar')}</div>
 </div>`;
}
export function shell() {
  return `<a class="skip" href="#connections">${t('Prejsť na výsledky', 'Skip to results')}</a>
 <header class="mast">
 <div class="width">
  <div class="nav">
   <div class="brand"><img src="./mark.svg" width="36" height="36" alt="">Prestup BK</div>
   <span class="region">${t('Bratislava a okolie', 'Bratislava region')}</span>
   <button class="info" aria-label="${t('O aplikácii', 'About')}" data-action="about">${icon('info')}<span>${t('O aplikácii', 'About')}</span></button>
   <div class="languages" role="group" aria-label="${t('Jazyk', 'Language')}">
    <button lang="sk" data-lang="sk" aria-label="SK · Slovenčina" aria-pressed="${lang === 'sk'}">SK</button>
    <button lang="en" data-lang="en" aria-label="EN · English" aria-pressed="${lang === 'en'}">EN</button>
   </div>
  </div>
  <div class="sky"><h1>${t('Kam cestujete?', 'Where to?')}</h1>
   <img src="./skyline.svg" width="760" height="118" alt=""></div>
  <form id="search" novalidate>
   <fieldset id="controls" disabled>
   <legend class="sr">${t('Vyhľadanie spojenia', 'Plan your journey')}</legend>
   <div class="search-band">
    <div class="stations">
     ${stopInput('from')}
     <button id="swap" type="button" class="swap" aria-label="${t('Vymeniť zastávky', 'Swap stops')}" data-action="swap">${icon('swap')}</button>
     ${stopInput('to')}
    </div>
    <div class="schedule">
     ${dateInput('date', 'date', t('Dátum', 'Date'))}
     ${dateInput('time', 'time', t('Odchod od', 'Depart from'))}
    </div>
    <button class="submit" id="submit" type="submit">${icon('search')}${t('Vyhľadať', 'Search')}</button>
   </div>
   <div class="preferences">
    <button class="now" type="button" data-action="now">${icon('clock')}${t('Teraz', 'Now')}</button>
    <div class="adjust">
     <label class="picker">${icon('swap')}
      <span class="sr">${t('Počet prestupov', 'Changes')}</span>
      <select id="changes">
       <option value="0">${t('Bez prestupu', 'Direct only')}</option>
       <option value="1">${t('Najviac 1 prestup', 'Up to 1 change')}</option>
       <option value="2">${t('Najviac 2 prestupy', 'Up to 2 changes')}</option>
      </select>${icon('down')}
     </label>
     <label class="picker buffer">${icon('walk')}
      <span class="sr">${t('Rezerva navyše na prestup', 'Extra time per change')}</span>
      <select id="minutes">
       ${[2, 3, 5, 8, 12, 15].map((n) => `<option value="${n}">${t('Rezerva', 'Buffer')} ${n} min</option>`).join('')}
      </select>${icon('down')}
     </label>
    </div>
    <button type="button" data-action="examples" class="examples">${icon('list')}${t('Príklady trás', 'Example trips')}</button>
   </div>
   </fieldset>
   <span id="hint" class="sr">${t('Zadajte názov bez diakritiky alebo s ňou. Šípkami vyberte zastávku, Enterom ju potvrďte.', 'Type a name with or without accents. Use the arrow keys to select a stop and Enter to confirm.')}</span>
   <p role="alert" id="issue" hidden></p>
  </form>
 </div>
 </header>
 <section id="source" aria-label="${t('Zdroj údajov', 'Data source')}"></section>
 <div id="notices" class="width"></div>
 <div class="sr" id="live" role="status" aria-atomic="true"></div>
 <section id="connections" class="width" aria-label="${t('Výsledky hľadania', 'Search results')}" tabindex="-1">
  <p class="loading">${t('Pripravujem cestovný poriadok…', 'Preparing the timetable…')}</p>
 </section>
 <footer><div class="width">
  <div class="footer-copy">${t('Nezávislý projekt bez prepojenia na IDS BK.', 'Independent project, unaffiliated with IDS BK.')}<div id="attribution"></div></div>
  <button data-action="about">${t('Zdroje a výpočet', 'Sources and method')}</button>
  ${link(publicLinks.official, t('Oficiálny web IDS BK', 'Official IDS BK website'))}
 </div></footer>
 <dialog id="modal" aria-labelledby="modal-heading"></dialog>`;
}

const trouble = (reason) =>
  reason === 'unsupported'
    ? t(
        'Tento prehliadač nevie rozbaliť súbor GTFS. Skúste aktuálny prehliadač.',
        'This browser cannot decompress GTFS files. Try an up-to-date browser.'
      )
    : reason === 'network'
      ? t('Súbor sa nepodarilo stiahnuť.', 'The file could not be downloaded.')
      : t('Súbor sa nepodarilo overiť alebo spracovať.', 'The file could not be validated or read.');

export function sourceBar({ view, official, phase, failures, refreshFailed }) {
  if (phase) {
    const step = phase.phase === 'network' ? t('Sťahujem', 'Downloading') : t('Spracúvam', 'Reading');
    return `<div class="width callout"><div class="notice-title"><span class="busy-icon"></span><strong>${step} · ${sourceName(phase.id)}</strong><span class="transfer-progress" hidden></span>
   <span>${t('Dáta ostávajú v tejto karte.', 'Data stays in this tab.')}</span></div>
   <button data-action="cancel">${icon('close')}${t('Zrušiť', 'Cancel')}</button></div>`;
  }
  const fetched = view?.feeds?.find((f) => f.fetched)?.fetched;
  const stamp = fetched ? local(fetched) : null;
  const troubleBox = failures.length
    ? `<div class="source-failures width" role="alert">
  <strong>${refreshFailed ? t('Obnova zlyhala. Používame predtým stiahnuté údaje.', 'Refresh failed. We kept the previously loaded data.') : official ? t('K dispozícii je iba časť siete.', 'Only part of the network is available.') : t('Zostáva zapnutá ukážka.', 'The demo remains active.')}</strong>
  ${failures.map(({ id, reason }) => `<span>${sourceName(id)} · ${trouble(reason)}</span>`).join('')}</div>`
    : '';
  const demo = `<div class="width callout">
  <div class="notice-title">${icon('info')}<strong>${t('Ukážková sieť', 'Demo network')}</strong>
  <span>${t('Zastávky, linky aj časy sú vymyslené.', 'All stops, lines and times are fictional.')}</span></div>
  <button class="fetch" data-action="official">${icon('download')}${t('Načítať poriadky IDS BK', 'Load IDS BK timetables')}<span>ArcGIS · ~8 MB</span></button>
 </div>`;
  const normal = `<div class="width callout">
  <div class="notice-title">${icon('check')}<strong>${t('Plánované spoje IDS BK', 'IDS BK schedules')}</strong>
  <span>${t('Načítané', 'Fetched')} ${stamp ? shortDate(stamp.date) + ' · ' + stamp.time : ''} · ${t('bez živých údajov', 'no live updates')}</span></div>
  <div class="source-options"><button data-action="coverage">${t('Platnosť', 'Coverage')}</button>
  <button data-action="official">${icon('refresh')}${t('Obnoviť', 'Refresh')}</button>
  <button data-action="demo">${t('Ukážka', 'Demo')}</button></div>
 </div>`;
  return (official ? normal : demo) + troubleBox;
}

function overnightStamp(sec) {
  const stamp = local(sec);
  const { date, time, second } = stamp;
  const fold = occurrence(sec, stamp);
  const offset = fold === 'B' ? ' UTC+1' : fold === 'A' ? ' UTC+2' : '';
  return shortDate(date) + ' · ' + time + (second === '00' ? '' : ':' + second) + offset;
}

export function coverageNotices(view, date) {
  const today = local().date,
    notes = [];
  for (const f of view.feeds) {
    const real = f.id !== 'demo',
      todayCovered = f.dates.includes(today),
      span = shortDate(f.start) + ' – ' + shortDate(f.end);
    if (real && !todayCovered)
      notes.push(
        `${sourceName(f.id)} · ${t('Dnešok nie je v kalendári premávky. Obdobie', 'Today is outside the service calendar. Service range')} ${span}.`
      );
    if (f.overnightUntil !== null && date > f.end && date <= local(f.overnightUntil).date)
      notes.push(
        `${sourceName(f.id)} · ${t('Iba nočné spoje z predošlých dní premávky. Posledný odchod', 'Only overnight services from earlier days. Last departure')} ${overnightStamp(f.overnightUntil)}.`
      );
    else if (real && todayCovered && !f.dates.includes(date))
      notes.push(
        `${sourceName(f.id)} · ${t('Pre vybraný deň nemáme celý poriadok. Dostupné obdobie', 'No full timetable on the selected day. Service range')} ${span}.`
      );
  }
  if (!notes.length) return '';
  return `<div class="coverage-warning" role="status">${icon('alert')}<div>${notes.map((n) => '<p>' + h(n) + '</p>').join('')}
  <strong>${t('Zobrazený dátum', 'Displayed date')} ${shortDate(date)}</strong></div></div>`;
}

export function panel(heading, content) {
  return `<div class="modal-bar"><h2 id="modal-heading">${heading}</h2><button data-action="close" aria-label="${t('Zavrieť', 'Close')}" autofocus>${icon('close')}</button></div><div class="modal-body">${content}</div>`;
}

export function attribution(view) {
  if (!view?.feeds.some((f) => f.id === 'city')) return '';
  return `<small>${t('Spracované údaje MHD', 'Adapted city schedules')} · ${link(publicLinks.cityItem, 'Dopravný podnik Bratislava, a. s.')} · ${link(publicLinks.ccBy, 'CC BY 4.0')}</small>`;
}

export function about(view, onlyCoverage = false) {
  const real = view?.feeds?.filter((f) => f.id !== 'demo') ?? [];
  const sources = real.length
    ? real
        .map((f) => {
          const fetched = local(f.fetched);
          return `<section><h3>${sourceName(f.id)}</h3>
   <p><strong>${shortDate(f.start)} – ${shortDate(f.end)}</strong> · ${f.counts.routes} ${t('liniek', 'routes')}</p>
   ${f.overnightUntil === null ? '' : '<p>' + t('Posledný nočný odchod', 'Final overnight departure') + ' · ' + overnightStamp(f.overnightUntil) + '</p>'}
   <p>${t('Stiahnuté', 'Downloaded')} ${shortDate(fetched.date)} · ${fetched.time}
    ${f.version ? ' · ' + t('Verzia ', 'Version ') + h(f.version) : ''}</p></section>`;
        })
        .join('')
    : `<p><strong>${t('Aktívna je ukážka. Všetky názvy zastávok, linky aj časy v nej sú vymyslené.', 'The demo is active. Its stop names, lines and times are fictional.')}</strong></p>`;
  const data = `${sources}${attribution(view)}<p>${t('Údaje poskytuje IDS BK. Načítanie stiahne dostupné cestovné poriadky regionálnych autobusov a bratislavskej MHD zo služby ArcGIS priamo do pamäte tejto karty. Obdobie je odvodené z dní premávky. Čas stiahnutia neudáva vek súboru.', 'IDS BK publishes regional bus and Bratislava transit timetables. Loading downloads the available feeds from ArcGIS directly into this tab’s memory. Coverage is calculated from service days. Download time does not indicate file age.')}</p>
  <p>${t('Vyhľadávanie prebieha vo vašom zariadení. Na ArcGIS sa odošlú len bežné požiadavky na súbory vrátane sieťovej adresy. Hľadané miesta a časy zostanú v prehliadači.', 'Searches run on your device. ArcGIS receives standard file requests including your network address. Searched stops and times stay in the browser.')}</p>
  <p>${link(publicLinks.openData, t('Otvorené dáta IDS BK', 'IDS BK open data'))}</p>`;
  if (onlyCoverage) return panel(t('Platnosť poriadkov', 'Timetable coverage'), data);
  return panel(
    t('O aplikácii Prestup BK', 'About Prestup BK'),
    `
 <p>${t('Nezávislý plánovač pre Bratislavu a okolie. Nie je súčasťou IDS BK ani aplikáciou dopravcu. Vlaky, ceny, výluky a aktuálne meškania nezobrazuje. Pred cestou si spojenie overte u dopravcu.', 'Independent planner for Bratislava and its surroundings. Unaffiliated with IDS BK or transport operators. Trains, fares, disruptions and current delays are not included. Verify your journey with the operator.')}</p>
 <h3>${t('Spojenia a prestupy', 'Journeys and changes')}</h3>
 <p>${t('Hľadáme odchody v nasledujúcich 6 hodinách s trvaním cesty do 4 hodín. Porovnávame čas príchodu, odchodu a počet prestupov. Zobrazíme najviac 60 výhodných možností. Neskorší odchod s rovnakým alebo skorším príchodom a najviac rovnakým počtom prestupov nahradí skorší.', 'We search the next 6 hours of departures, allowing trips up to 4 hours. Results compare arrival time, departure time and changes. We show up to 60 useful options. A later departure replaces an earlier one if it arrives at least as early with no more changes.')}</p>
 <p>${t('Prestup zahŕňa vašu rezervu a odhad presunu. Vzdušnú vzdialenosť násobíme 1,35 a pri rýchlosti 70 m/min zaokrúhľujeme čas nahor. Pri presune medzi Bratislava, AS a uličnými zastávkami pridáme 3 minúty. Schody, priechody a prístupnosť nepoznáme.', 'A change includes your buffer plus an estimated walk. We multiply straight-line distance by 1.35, use 70 m/min and round up to a full minute. Moving between Bratislava, AS and surface stops adds 3 minutes. Stairs, crossings and accessibility are unknown.')}</p>
 <p>${t('Čas navyše ostane po odpočítaní presunu a zvolenej rezervy. Keď spoj zmeškáte, môžete hľadať ďalší odchod z toho istého bodu v poriadku. Výsledok nepočíta s čakaním vodiča.', 'Time left excludes walking and your chosen buffer. If you miss a departure you can find later services from the same timetable stop. The calculation does not assume that a driver will wait.')}
 ${link(publicLinks.guarantees, t('Garancie nadväzností IDS BK', 'IDS BK connection guarantees'))}</p>
 <p>${t('Spájame blízke nástupištia s rovnakým názvom a niektoré prestupy uvedené v poriadku. Ďalšie pešie prepojenia môžu chýbať. Pri výslovnom pokračovaní vozidla pod iným číslom linky prestup nepočítame.', 'We join nearby platforms with matching names and certain transfers specified by the timetable. Other walking options may be missing. Explicit in-seat line changes do not count as transfers.')}</p>
 <p>${t('Časy sú miestne pre Bratislavu. Používame aj výnimky kalendára a nočné spoje predošlého dňa. Značka +1 znamená nasledujúci deň.', 'All times are local to Bratislava. Calendar exceptions and overnight trips from the preceding service day are included. +1 means the next day.')}</p>
 <p>${link(publicLinks.request, t('Ako fungujú zastávky na znamenie', 'How request stops work (SK)'))}</p>
 <h3>${t('Zdroje a súkromie', 'Sources and privacy')}</h3>${data}
 <p>${link(publicLinks.reference, t('Špecifikácia GTFS', 'GTFS reference'))}</p>`
  );
}
