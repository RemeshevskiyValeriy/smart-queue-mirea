// Place inside a relatively positioned, clipped banner. The artwork is decorative.
export function heroArt(position = 3) {
  const place = Number(position);
  const number = Number.isSafeInteger(place) && place > 0 ? String(place).padStart(2, '0') : '—';
  const paper = (layer) => `
    <div class="queue-ticket queue-ticket--${layer}">
      <div class="queue-ticket__paper">
        <div class="queue-ticket__body">
          <div class="queue-ticket__brand"><i></i>УМНАЯ ОЧЕРЕДЬ</div>
          <div class="queue-ticket__number"><small>№</small> ${number}</div>
          <div class="queue-ticket__footer"><span>РТУ МИРЭА</span><i></i><i></i><i></i></div>
        </div>
        <div class="queue-ticket__stub"><i></i><span>ТАЛОН · ${number}</span></div>
      </div>
    </div>`;
  return `<div class="ticket-art" aria-hidden="true">
    <div class="ticket-art__orbits"><i></i><i></i><i></i><i></i></div>
    <div class="ticket-art__scene">
      <div class="ticket-art__halo"></div>
      ${paper('back')}${paper('middle')}${paper('front')}
    </div>
  </div>`;
}
