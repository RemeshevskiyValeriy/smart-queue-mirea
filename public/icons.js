const paths = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M7.5 3v4m9-4v4M3 10.5h18"/>',
  ticket:'<path d="M3 6h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4zM15 7v2m0 2v2m0 2v2"/>',
  'arrow-right':'<path d="M4.5 12h15m-6-6 6 6-6 6"/>',
  'arrow-left':'<path d="M19.5 12h-15m6-6-6 6 6 6"/>',
  'arrow-up-right':'<path d="M6 18 18 6M6 6h12v12"/>',
  'chevron-right':'<path d="m9 5 7 7-7 7"/>','chevron-left':'<path d="m15 5-7 7 7 7"/>','chevron-down':'<path d="m6 9 6 6 6-6"/>',
  check:'<path d="m4.5 12 5 5 10-10"/>','check-circle':'<circle cx="12" cy="12" r="9"/><path d="m8 12 2.8 2.8 5-5.6"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 6.5v5.7l3.7 2.2"/>',
  timer:'<path d="M9 2h6m-3 3v2m6.8-.5 1.7-1.6"/><circle cx="12" cy="14" r="8"/><path d="m12 14 3.5-3.5"/>',
  users:'<circle cx="9" cy="8" r="3.2"/><path d="M2.5 20v-1.5a6.5 6.5 0 0 1 13 0V20m.2-15.1a3.3 3.3 0 0 1 0 6.2M18 14a5.8 5.8 0 0 1 3.5 5.4"/>',
  user:'<circle cx="12" cy="8" r="3.5"/><path d="M4.7 20a7.3 7.3 0 0 1 14.6 0"/>',
  database:'<ellipse cx="12" cy="5.6" rx="7.9" ry="3.3"/><path d="M4.1 5.6v12.6c0 1.8 3.5 3.3 7.9 3.3s7.9-1.5 7.9-3.3V5.6M4.1 12c0 1.8 3.5 3.3 7.9 3.3s7.9-1.5 7.9-3.3"/>',
  code:'<path d="m7 7-5 5 5 5m10-10 5 5-5 5M14.4 4.2l-4.8 15.6"/>',
  network:'<rect x="9" y="2.7" width="6" height="5.4" rx="1.3"/><rect x="2.3" y="15.8" width="6" height="5.4" rx="1.3"/><rect x="15.7" y="15.8" width="6" height="5.4" rx="1.3"/><path d="M12 8.3V12m-6.7 3.7v-2.2c0-.9.5-1.5 1.5-1.5h10.4c1 0 1.5.6 1.5 1.5v2.2"/>',
  layers:'<path d="m2 8 10-5 10 5-10 5zm0 4.5 10 5 10-5m-20 4.5 10 5 10-5"/>',
  book:'<path d="M12 6c-3-2-6-2.4-10-1v14c4-1.4 7-1 10 1 3-2 6-2.4 10-1V5c-4-1.4-7-1-10 1zm0 0v14"/>',
  'graduation-cap':'<path d="m2 9 10-5 10 5-10 5zM6 11.3v5.1c4 3.2 8 3.2 12 0v-5.1M22 9v7"/>',
  repeat:'<path d="m16 2 4 4-4 4M4 10V9a3 3 0 0 1 3-3h13M8 22l-4-4 4-4m12 0v1a3 3 0 0 1-3 3H4"/>',
  list:'<path d="M9 6h12M9 12h12M9 18h12"/><circle cx="4" cy="6" r=".7"/><circle cx="4" cy="12" r=".7"/><circle cx="4" cy="18" r=".7"/>',
  pin:'<path d="M19.5 10c0 5-7.5 11.3-7.5 11.3S4.5 15 4.5 10a7.5 7.5 0 1 1 15 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  filter:'<path d="M3 7h8m4 0h6M3 17h3m4 0h11"/><circle cx="13" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  search:'<circle cx="10.5" cy="10.5" r="6.8"/><path d="m15.7 15.7 4.8 4.8"/>',
  x:'<path d="m6 6 12 12M18 6 6 18"/>',plus:'<path d="M12 5v14M5 12h14"/>',minus:'<path d="M5 12h14"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.1"/>',
  bell:'<path d="M18 9a6 6 0 0 0-12 0c0 6-2 7-2 8h16c0-1-2-2-2-8m-11 0M10 20a2 2 0 0 0 4 0"/>',
  building:'<path d="m2 8 10-5 10 5zm1 13h18M5 10v8m5-8v8m4-8v8m5-8v8"/>',
  rotation:'<path d="M3 10a9 9 0 0 1 15-5l2 2M21 3v5h-5m5 6a9 9 0 0 1-15 5l-2-2m-1 4v-5h5"/>',
  play:'<path d="m7 4 14 8-14 8z"/>',flag:'<path d="M5 21V4m0 0c5-4 9 3 15-1v11c-6 4-10-3-15 1"/>',
  hourglass:'<path d="M5 3h14m-14 18h14M7 3v4c0 2 3 4 5 5-2 1-5 3-5 5v4m10-18v4c0 2-3 4-5 5 2 1 5 3 5 5v4"/>',
  move:'<path d="M3 8h17m-4-4 4 4-4 4M21 16H4m4-4-4 4 4 4"/>',
  'clipboard-list':'<rect x="4" y="4.5" width="16" height="16.5" rx="2"/><rect x="8" y="2" width="8" height="5" rx="1"/><path d="M8 11h8m-8 4h6"/>',
  dots:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'
};
const aliases = {overview:'grid','layout-grid':'grid','calendar-days':'calendar',records:'ticket','ticket-check':'ticket','map-pin':'pin',location:'pin',room:'pin','user-round':'user','users-round':'users',university:'building','book-open':'book','list-ordered':'list','list-checks':'list','circle-check':'check-circle','circle-check-big':'check-circle','rotate-ccw':'rotation',rotate:'rotation','repeat-2':'repeat',close:'x','circle-alert':'info',alert:'info',school:'graduation-cap',settings:'filter',sliders:'filter','sliders-horizontal':'filter',activity:'timer','arrow-left-right':'move','code-2':'code',braces:'code',layers3:'layers',clipboard:'clipboard-list',department:'building'};
export function icon(name, size = 20) {
  const shape = paths[name] || paths[aliases[name]] || paths.list;
  return `<svg class="icon" aria-hidden="true" focusable="false" width="${Number(size)||20}" height="${Number(size)||20}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${shape}</svg>`;
}
