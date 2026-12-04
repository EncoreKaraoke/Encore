// D-43: the room's settings on the wire, every field with its range, and the PUT patch's hand-written guard (API-02).
// The server stores today's wider row (`core/settings.ts`); `toRoomSettings` is the one mapping from it.
// See docs/SERVER.md#settings-scopes.
import type { RoomSettings as StoredRoomSettings } from './core/settings';

export type QueueOrder = 'fair' | 'fcfs' | 'shuffle' | 'least-recently-sung' | 'manual';
export type AudioOutput = 'tv' | 'soundbar' | 'box';
export type SongIntro = 'short' | 'full';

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
	songsPerGuest: 3 | 5 | null;
	presenceGraceMinutes: number;
	audioOutput: AudioOutput;
	guideLevelDefault: number;
	songIntro: SongIntro;
	phasePeakAt: number;
	phaseLateAt: number;
	autoStartSec: number;
	tvLyrics: TvLyricsSettings;
	tvBehind: 'beat' | 'one' | 'viz';
	tvDimLate: boolean;
	tvOnScreen: TvOnScreenSettings;
}

/** The phase times, which need `canRoom('phases')` (C-07); every other writable key needs `canRoom('settings')`. */
export const PHASE_KEYS = ['phasePeakAt', 'phaseLateAt'] as const;

const isInt = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const oneOf =
	(...values: readonly unknown[]) =>
	(v: unknown) =>
		values.includes(v);

/** Each writable key's accepted values (D-43's table). `queueOrder` is read-only (OD-07); the TV look (D-44) is
 *  written once its columns land (ENC-API-144). */
export const WRITABLE: Record<string, (v: unknown) => boolean> = {
	whoCanSkip: oneOf('everyone', 'singer'),
	songsPerGuest: oneOf(3, 5, null),
	presenceGraceMinutes: (v) => isInt(v, 1, 240),
	audioOutput: oneOf('tv', 'soundbar', 'box'),
	guideLevelDefault: (v) => typeof v === 'number' && v >= 0 && v <= 1,
	songIntro: oneOf('short', 'full'),
	phasePeakAt: (v) => isInt(v, 0, 2879),
	phaseLateAt: (v) => isInt(v, 0, 2879),
	autoStartSec: (v) => isInt(v, 0, 30)
};

/** The first field of `patch` that is not a writable key or is out of range, given the room's current phase times
 *  for the `phaseLateAt > phasePeakAt` rule; null when the whole patch is valid. */
export function patchError(
	patch: Record<string, unknown>,
	current: Pick<RoomSettings, 'phasePeakAt' | 'phaseLateAt'>
): string | null {
	for (const [key, value] of Object.entries(patch)) if (!WRITABLE[key]?.(value)) return key;
	const peak = (patch.phasePeakAt ?? current.phasePeakAt) as number;
	const late = (patch.phaseLateAt ?? current.phaseLateAt) as number;
	if (late <= peak) return 'phaseLateAt' in patch ? 'phaseLateAt' : 'phasePeakAt';
	return null;
}

/** The wire settings from the stored row. shortcut: the TV look is D-44's defaults (ENC-API-144 moves it), but for
 *  the reactions switch, which today's row already holds. */
export function toRoomSettings(r: StoredRoomSettings): RoomSettings {
	return {
		queueOrder: r.queueOrder,
		whoCanSkip: r.whoCanSkip,
		songsPerGuest: r.songsPerGuest,
		presenceGraceMinutes: r.presenceGraceMinutes,
		audioOutput: r.audioOutput,
		guideLevelDefault: r.guideLevelDefault,
		songIntro: r.songIntro,
		phasePeakAt: r.phasePeakAt,
		phaseLateAt: r.phaseLateAt,
		autoStartSec: r.autoStartSec,
		tvLyrics: { style: 'fill', size: 'big', font: 'sign', caps: 'as', lines: '1', nudge: 0 },
		tvBehind: 'beat',
		tvDimLate: false,
		tvOnScreen: { progress: true, next: 'end', cheers: r.tvReactions, qr: 'between', code: true }
	};
}
