// The drawer's two snaps (02 C1b C-DRW-02): the song card opens at the first, The line at the second (C-DRW-01).
export const SNAPS = [0.5, 0.88] as const;
/** The drawer's parts: the song card, The line, and On deck, the subpage Get ready opens (G-23, DL-BLD-205). */
export type DrawerPart = NonNullable<App.PageState['drawer']>;
export const snapFor = (at: DrawerPart): number => (at === 'song' ? 0 : 1);
