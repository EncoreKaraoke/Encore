// The kit's own words (#5852): parts that sit inside composite rows (a sheet, a confirm, a button inside SettingsRow)
// read them from here, so a prop doesn't leak into every row that draws them. One key per part. The phone's and the
// admin's shells and the gallery layout set it once; a part under no provider throws, never falls back to a string.
import { getContext, setContext } from 'svelte';
import type { ApiError } from '$lib/contract';
import type { ToastWords } from './toast/words';
import { setOfflineLine } from './disclosure/tap-offline';

export interface KitWords {
	/** ResponsiveSheet: its corner close, the grab's name, the offline chip. */
	sheet: { close: string; dragClose: string; offline: string };
	/** EncPushPage: its back chevron's name. */
	pushPage: { back: string };
	/** SongRow: its Add action, the swipe's word, its badges, and its ⋯'s name. */
	songRow: { add: string; swipe: string; inLine: string; banned: string; more: (title: string) => string };
	/** Confirm: its Cancel and the plate for a failed confirm. */
	confirm: { cancel: string; couldntSave: string; couldntSaveShort: string; rateLimited: string };
	/** InfoPop: the (i) button's name for a label. */
	infoPop: { about: (label: string) => string };
	/** Button's `offline` reason, and the toast tap-offline shows for it. */
	tapOffline: string;
	/** SkeletonRows and SkeletonTiles' name, SlowLine's title. */
	loading: { label: string; slow: string };
	toast: ToastWords;
	/** AddButton (C2): its name in each state, and the "Added" pill's word. */
	addButton: {
		label: (title: string, artist: string) => string;
		prepSuffix: (makeMin?: number) => string;
		doneLabel: (title: string, artist: string) => string;
		mineLabel: (title: string, artist: string) => string;
		cantLabel: (title: string, artist: string) => string;
		done: string;
	};
	/** SingerChip (C7): the name for the viewer, and the away and host words. */
	singer: { you: string; away: string; host: string };
	/** SettingsRow (C13): its save states, the stepper's −/+ names, the lock line, and the toast for a mid-save lock. */
	settingsRow: {
		saving: string;
		saved: string;
		couldntSave: string;
		couldntSaveShort: string;
		tryAgain: string;
		less: (label: string) => string;
		more: (label: string) => string;
		lockAway: (host: string, opensInMin: number) => string;
		locked: (host: string) => string;
		lockedToast: (err: ApiError, nameOf: (pid: string) => string | undefined) => string;
	};
}

const KEY = Symbol('kit-words');

/** Called at init by a shell or the gallery layout. */
export function setKitWords(words: KitWords): void {
	setContext(KEY, words);
	setOfflineLine(words.tapOffline);
}

/** For SSR tests: the context map a render needs to give a part its words. */
export const kitWordsContext = (words: KitWords): Map<unknown, unknown> => new Map([[KEY, words]]);

/** At component init: the words, or `null` for a part that only needs them sometimes (Button outside a shell). */
export const kitWordsIfAny = (): KitWords | null => getContext<KitWords | undefined>(KEY) ?? null;

/** At component init: the words of the shell above. Throws with no provider. */
export function kitWords(): KitWords {
	return need(kitWordsIfAny());
}

export function need(words: KitWords | null): KitWords {
	if (!words) throw new Error('A kit part needs KitWords: set them with setKitWords in the shell above it');
	return words;
}
