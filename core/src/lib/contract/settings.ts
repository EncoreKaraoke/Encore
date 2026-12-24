// D-43, D-44: the room's settings on the wire, every field with its range, and the PUT patch's hand-written guard (API-02).
// The server stores today's wider row (`core/settings.ts`); `toRoomSettings` is the one mapping from it.
// See docs/SERVER.md#settings-scopes.
import { DEFAULT_GLOBAL_SETTINGS, isSongsPerGuest, type StoredRoomSettings } from './core/settings';
import { isListShelves, type ListShelves } from './lists';

export type QueueOrder = 'fair' | 'fcfs' | 'shuffle' | 'least-recently-sung' | 'manual';
export type AudioOutput = 'tv' | 'soundbar' | 'box';

export interface TvLyricsSettings {
	style: 'fill' | 'bounce' | 'line';
	size: 'big' | 'bigger' | 'huge';
	font: 'sign' | 'plain';
	caps: 'as' | 'caps';
	lines: '0' | '1' | '2';
	nudge: number;
}

export interface TvOnScreenSettings {
	progress: boolean;
	next: 'end' | 'always' | 'off';
	cheers: boolean;
	qr: 'between' | 'always' | 'off';
	code: boolean;
}

export interface RoomSettings {
	queueOrder: QueueOrder;
	whoCanSkip: 'everyone' | 'singer';
	songsPerGuest: number | null;
	/** NG-071 (5), read-only: the box's Processing at once (`maxProcessesPerSinger`, 0 = No limit), the most
	 *  `songsPerGuest` may be. */
	processCap: number;
	presenceGraceMinutes: number;
	audioOutput: AudioOutput;
	guideLevelDefault: number;
	phasePeakAt: number;
	phaseLateAt: number;
	autoStartSec: number;
	callWaitSec: number;
	tvLyrics: TvLyricsSettings;
	tvBehind: 'beat' | 'one' | 'viz';
	tvDimLate: boolean;
	tvOnScreen: TvOnScreenSettings;
	/** The reading under each sung line (proposal 46); C-04's switch. */
	lyricsRomanization: boolean;
	/** The sung line's English (proposal 49); C-04's switch. */
	lyricsTranslation: boolean;
	/** Up for grabs (proposal 42): with nobody in line, ready songs to start from; C-02's switch. */
	upForGrabs: boolean;
	/** #6103: the outside shelves Discover shows, replaced whole by a patch (`isListShelves`). */
	listShelves: ListShelves;
}

/** `PUT /api/room/settings`'s `patch`: D-44's groups merge shallowly, so each names only the fields it changes. */
export type RoomSettingsPatch = Partial<Omit<RoomSettings, 'tvLyrics' | 'tvOnScreen' | 'processCap'>> & {
	tvLyrics?: Partial<TvLyricsSettings>;
	tvOnScreen?: Partial<TvOnScreenSettings>;
};

/** The phase times, which need `canRoom('phases')` (C-07); every other writable key needs `canRoom('settings')`. */
export const PHASE_KEYS = ['phasePeakAt', 'phaseLateAt'] as const;

const isInt = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const oneOf =
	(...values: readonly unknown[]) =>
	(v: unknown) =>
		values.includes(v);

const isBool = (v: unknown) => typeof v === 'boolean';
const isGroup = (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v);
/** Seconds, −1 … 1 in steps of 0.1 (D-44). */
const isNudge = (v: unknown) =>
	typeof v === 'number' && v >= -1 && v <= 1 && Math.abs(v * 10 - Math.round(v * 10)) < 1e-9;

/** D-44's nested groups: a patch names some of their fields (a shallow merge), and an unknown field is ignored. */
const GROUPS: Record<'tvLyrics' | 'tvOnScreen', Record<string, (v: unknown) => boolean>> = {
	tvLyrics: {
		style: oneOf('fill', 'bounce', 'line'),
		size: oneOf('big', 'bigger', 'huge'),
		font: oneOf('sign', 'plain'),
		caps: oneOf('as', 'caps'),
		lines: oneOf('0', '1', '2'),
		nudge: isNudge
	},
	tvOnScreen: {
		progress: isBool,
		next: oneOf('end', 'always', 'off'),
		cheers: isBool,
		qr: oneOf('between', 'always', 'off'),
		code: isBool
	}
};

/** Each writable key's accepted values (D-43's table, D-44's TV look). `queueOrder` is read-only (OD-07). */
export const WRITABLE: Record<string, (v: unknown) => boolean> = {
	whoCanSkip: oneOf('everyone', 'singer'),
	songsPerGuest: isSongsPerGuest,
	presenceGraceMinutes: (v) => isInt(v, 1, 240),
	audioOutput: oneOf('tv', 'soundbar', 'box'),
	guideLevelDefault: (v) => typeof v === 'number' && v >= 0 && v <= 1,
	phasePeakAt: (v) => isInt(v, 0, 2879),
	phaseLateAt: (v) => isInt(v, 0, 2879),
	autoStartSec: (v) => isInt(v, 0, 30),
	callWaitSec: (v) => isInt(v, 0, 30),
	tvLyrics: isGroup,
	tvBehind: oneOf('beat', 'one', 'viz'),
	tvDimLate: isBool,
	tvOnScreen: isGroup,
	lyricsRomanization: isBool,
	lyricsTranslation: isBool,
	upForGrabs: isBool,
	listShelves: isListShelves
};

/** The first field of `patch` that is not a writable key or is out of range (`tvLyrics.size` inside a group), given
 *  the room's current phase times for the `phaseLateAt > phasePeakAt` rule; null when the whole patch is valid. */
export function patchError(
	patch: Record<string, unknown>,
	current: Pick<RoomSettings, 'phasePeakAt' | 'phaseLateAt'>
): string | null {
	for (const [key, value] of Object.entries(patch)) {
		// Own keys only: a client's `__proto__` or `constructor` must not read as a validator (#3819).
		const valid = Object.hasOwn(WRITABLE, key) ? WRITABLE[key] : undefined;
		if (!valid?.(value)) return key;
		if (!Object.hasOwn(GROUPS, key)) continue;
		const group = GROUPS[key as keyof typeof GROUPS];
		for (const [field, v] of Object.entries(value as object)) {
			const ok = Object.hasOwn(group, field) ? group[field] : undefined;
			if (ok && !ok(v)) return `${key}.${field}`;
		}
	}
	const peak = (patch.phasePeakAt ?? current.phasePeakAt) as number;
	const late = (patch.phaseLateAt ?? current.phaseLateAt) as number;
	if (late <= peak) return 'phaseLateAt' in patch ? 'phaseLateAt' : 'phasePeakAt';
	return null;
}

const SCALE: Record<TvLyricsSettings['size'], number> = { big: 80, bigger: 100, huge: 125 };
const LINES: Record<TvLyricsSettings['lines'], [number, number]> = { '0': [0, 0], '1': [1, 1], '2': [1, 2] };
const LEAD_AT_ZERO_MS = 40;

/** A valid wire patch (`patchError` is null) as the stored columns it writes (D-44's table); a field the patch does
 *  not name is left out, so each group merges shallowly. */
export function toStoredPatch(patch: RoomSettingsPatch): Partial<StoredRoomSettings> {
	const { tvLyrics, tvOnScreen, ...flat } = patch;
	const out: Partial<StoredRoomSettings> = { ...flat };
	const l = tvLyrics ?? {};
	if (l.style)
		Object.assign(out, {
			lyricsHighlight: l.style === 'fill' ? 'word' : l.style === 'line' ? 'line' : 'off',
			lyricsBall: l.style === 'bounce' ? 'bounce' : 'off'
		});
	if (l.size) out.lyricsScalePct = SCALE[l.size];
	if (l.font) out.lyricsFont = l.font === 'sign' ? 'sign' : 'system';
	if (l.caps) out.lyricsCase = l.caps === 'caps' ? 'upper' : 'natural';
	if (l.lines) [out.lyricsLinesBefore, out.lyricsLinesAfter] = LINES[l.lines];
	if (l.nudge !== undefined) out.lyricsLeadMs = Math.round(LEAD_AT_ZERO_MS - l.nudge * 1000);
	const s = tvOnScreen ?? {};
	if (s.progress !== undefined) out.tvProgressStyle = s.progress ? 'edge' : 'off';
	if (s.next) out.tvNextMode = s.next;
	if (s.cheers !== undefined) out.tvReactions = s.cheers;
	if (s.qr) out.tvQrMode = s.qr;
	if (s.code !== undefined) out.tvCodeShown = s.code;
	return out;
}

/** The TV look read back from columns the old Settings screen may have set to any value in their range: each takes
 *  the nearest choice. */
function tvLyricsOf(r: StoredRoomSettings): TvLyricsSettings {
	const style = r.lyricsBall !== 'off' ? 'bounce' : r.lyricsHighlight === 'line' ? 'line' : 'fill';
	const size = r.lyricsScalePct < 90 ? 'big' : r.lyricsScalePct < 112.5 ? 'bigger' : 'huge';
	const lines = r.lyricsLinesBefore === 0 && r.lyricsLinesAfter === 0 ? '0' : r.lyricsLinesAfter >= 2 ? '2' : '1';
	const nudge = Math.max(-1, Math.min(1, Math.round((LEAD_AT_ZERO_MS - r.lyricsLeadMs) / 100) / 10)) || 0;
	return {
		style,
		size,
		font: r.lyricsFont === 'sign' ? 'sign' : 'plain',
		caps: r.lyricsCase === 'upper' ? 'caps' : 'as',
		lines,
		nudge
	};
}

/** The wire settings from the stored row and the box's `maxProcessesPerSinger` (fixtures take the default). */
export function toRoomSettings(
	r: StoredRoomSettings,
	processCap: number = DEFAULT_GLOBAL_SETTINGS.maxProcessesPerSinger
): RoomSettings {
	return {
		queueOrder: r.queueOrder,
		whoCanSkip: r.whoCanSkip,
		songsPerGuest: r.songsPerGuest,
		processCap,
		presenceGraceMinutes: r.presenceGraceMinutes,
		audioOutput: r.audioOutput,
		guideLevelDefault: r.guideLevelDefault,
		phasePeakAt: r.phasePeakAt,
		phaseLateAt: r.phaseLateAt,
		autoStartSec: r.autoStartSec,
		callWaitSec: r.callWaitSec,
		tvLyrics: tvLyricsOf(r),
		tvBehind: r.tvBehind,
		tvDimLate: r.tvDimLate,
		tvOnScreen: {
			progress: r.tvProgressStyle !== 'off',
			next: r.tvNextMode,
			cheers: r.tvReactions,
			qr: r.tvQrMode,
			code: r.tvCodeShown
		},
		lyricsRomanization: r.lyricsRomanization,
		lyricsTranslation: r.lyricsTranslation,
		upForGrabs: r.upForGrabs,
		listShelves: r.listShelves
	};
}
