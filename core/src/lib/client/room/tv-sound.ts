// ENC-NGSET-004 TV and sound (settings.md §1 settings-tv): the page's three switches read off and written to D-44's
// `tvOnScreen`, and the Lines row's counts. Pure, so the mapping is unit-tested; the page draws it.
import { t } from '$lib/copy';
import type { TvBehind, TvLyricsSettings, TvOnScreenSettings } from '$lib/party/phone-view';

/** #6172: a backdrop's name on TV and sound and Room settings, the mock's (Picture, Colour); the Visualizer keeps its. */
export const lookName = (v: TvBehind): string => (v === 'viz' ? t.room.behind.viz : t.room.tvSound.looks[v]);

/** Lines counts the words on the TV (1, 2, 3); the room keeps the lines around the sung one ('0', '1', '2'). */
export const LINES_SHOWN: Record<TvLyricsSettings['lines'], string> = { '0': '1', '1': '2', '2': '3' };

export interface TvSwitches {
	upNext: boolean;
	joinCode: boolean;
	cheers: boolean;
}

/** Up next is on unless Who sings next is Off; Join code is on while the QR or the code shows. */
export const switchesOf = (s: TvOnScreenSettings): TvSwitches => ({
	upNext: s.next !== 'off',
	joinCode: s.qr !== 'off' || s.code,
	cheers: s.cheers
});

/** One switch's `tvOnScreen` patch. Switched on, Up next is Near the end and Join code shows the QR between songs
 *  and the code (D-44's defaults); off, each is Off. */
export function switchPatch(which: keyof TvSwitches, on: boolean): Partial<TvOnScreenSettings> {
	if (which === 'upNext') return { next: on ? 'end' : 'off' };
	if (which === 'joinCode') return { qr: on ? 'between' : 'off', code: on };
	return { cheers: on };
}
