// TV-47: the page's shell, read from `?shell=android` once, into `tvEnv().shell`. It changes behaviour only where the
// Android TV guidelines say so; everything else behaves the same in a desktop browser.

export type TvShell = 'android' | 'browser';

export const shellOf = (search: string): TvShell =>
	new URLSearchParams(search).get('shell') === 'android' ? 'android' : 'browser';

let env: { shell: TvShell } | null = null;

/** Read once, on first use in the browser; later changes to the URL don't move it. */
export function tvEnv(search: () => string = () => location.search): { shell: TvShell } {
	return (env ??= { shell: shellOf(search()) });
}
