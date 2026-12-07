/** Map markers drawn with CSS (Leaflet's default PNG icon breaks under Vite). Styles: index.css `.daldal-pin`. */
import L from 'leaflet';

const circle = (html: string, extra = '') =>
  L.divIcon({
    className: `daldal-pin ${extra}`.trim(),
    html: `<span>${html}</span>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  });

/** Our shop: start (and end) of the route. */
export const homePin = (): L.DivIcon => circle('🏠', 'daldal-pin--home');

/** Stop number `n` on the route. */
export const numberPin = (n: number): L.DivIcon => circle(String(Math.trunc(n)));

/** The point being picked: a teardrop whose tip is the location. */
export const plainPin = (): L.DivIcon =>
  L.divIcon({
    className: 'daldal-pin daldal-pin--drop',
    html: '<span></span>',
    iconSize: [30, 30],
    iconAnchor: [15, 34],
  });
