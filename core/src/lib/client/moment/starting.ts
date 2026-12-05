// S-09 (#2539): a page `load` runs beside its layout's. While the box is starting the layout draws S-09 in the page's
// place, so the page load stops there and fetches nothing: an API answering `503 starting` would otherwise become the
// page's own error (S-02, S-03) and replace S-09. S-09's retry re-runs every load, so this data is never read.

/** What a page load returns after `if ((await parent()).starting)`: nothing, typed as the page's own data. */
export const whileStarting = (): never => undefined as never;
