// Media queries behind viewport.svelte.ts, from breakpoint.tablet and breakpoint.wide (core/design/tokens).
export const TABLET_QUERY = '(width > 37.5em)';
export const WIDE_QUERY = '(width >= 64em)';
export const COARSE_QUERY = '(pointer: coarse)';
// ENC-NGW-001 (AT-W-35, NG-068): the wide canvas starts at breakpoint.tablet itself, 600 px, so its query is `>=`.
// The size classes above keep TABLET_QUERY's `>`.
export const CANVAS_QUERY = '(width >= 37.5em)';

export type LayoutSize = 'phone' | 'tablet' | 'wide';
export type Pointer = 'coarse' | 'fine';

export const sizeOf = (tablet: boolean, wide: boolean): LayoutSize => (wide ? 'wide' : tablet ? 'tablet' : 'phone');
export const pointerOf = (coarse: boolean): Pointer => (coarse ? 'coarse' : 'fine');
