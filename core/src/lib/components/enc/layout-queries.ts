// Media queries behind viewport.svelte.ts, from breakpoint.tablet and breakpoint.wide (core/design/tokens).
export const TABLET_QUERY = '(width > 37.5em)';
export const WIDE_QUERY = '(width >= 64em)';
export const COARSE_QUERY = '(pointer: coarse)';

export type LayoutSize = 'phone' | 'tablet' | 'wide';
export type Pointer = 'coarse' | 'fine';

export const sizeOf = (tablet: boolean, wide: boolean): LayoutSize => (wide ? 'wide' : tablet ? 'tablet' : 'phone');
export const pointerOf = (coarse: boolean): Pointer => (coarse ? 'coarse' : 'fine');
