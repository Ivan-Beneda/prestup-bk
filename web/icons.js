const artwork = {
  arrow: '<path d="M3 12h17m-6-6 6 6-6 6"/>',
  swap: '<path d="M3 7h17m-4-4 4 4-4 4M21 17H4m4-4-4 4 4 4"/>',
  origin: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"/>',
  destination: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.8"/>',
  calendar:
    '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18M8 14h2m4 0h2m-8 3h2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.4"/>',
  print: '<path d="M6 9V3h12v6M6 17H3V9h18v8h-3M6 14h12v7H6zm11-2h1"/>',
  refresh: '<path d="M4 10a8 8 0 1 1 0 5m0-10v5h5"/>',
  transfer: '<path d="M4 7h7a5 5 0 0 1 5 5v7m-4-4 4 4 4-4M7 4 4 7l3 3"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  forward: '<path d="m9 6 6 6-6 6"/>',
  back: '<path d="m15 6-6 6 6 6"/>',
  search: '<circle cx="10" cy="10" r="7"/><path d="M15 15l6 6"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  alert: '<path d="m12 3 10 17H2L12 3zm0 6v4m0 3v.2"/>',
  map: '<path d="m2 6 7-3 6 3 7-3v15l-7 3-6-3-7 3V6zm7-3v15m6-12v15"/>',
  external: '<path d="M13 4h7v7m0-7L10 14m9 0v6H4V5h6"/>',
  bus: '<rect x="5" y="3" width="14" height="16" rx="3"/><path d="M5 7h14M5 13h14M8 16h1m6 0h1m-9 3v2m10-2v2"/>',
  tram: '<rect x="5" y="6" width="14" height="12" rx="3"/><path d="M5 12h14M12 6l-3-3h6l-3 3M8 15h1m6 0h1m-7 3-3 3m9-3 3 3"/>',
  trolley:
    '<rect x="5" y="6" width="14" height="13" rx="3"/><path d="M5 13h14M10 6 7 2m9 4-3-4M8 16h1m6 0h1m-9 3v2m10-2v2"/>',
  walk: '<circle cx="14" cy="4" r="1.5"/><path d="M5 12l3-4 5-1 4 5h3m-7-5-2 7 4 3v5m-4-8-2 5-4 2"/>',
  list: '<path d="M9 5h12M9 12h12m-12 7h12M4 5h.3M4 12h.3M4 19h.3"/>',
};
export function icon(name) {
  return (
    '<svg class="icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    artwork[name] +
    '</svg>'
  );
}
