// G-04: a cold load of `/join/[code]/login` renders `/join/[code]` with the sheet open over it (AR-32), so it takes
// that page's load (the layout's gate first, then the join preview).
export { load } from '../+page.server';
