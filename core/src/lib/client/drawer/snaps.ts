// The drawer's two snaps (02 C1b C-DRW-02): the song card opens at the first, The line at the second (C-DRW-01).
export const SNAPS = [0.5, 0.88] as const;
export const snapFor = (at: 'song' | 'line'): number => (at === 'line' ? 1 : 0);
