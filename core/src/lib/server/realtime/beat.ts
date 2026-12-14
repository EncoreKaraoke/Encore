// D-26: `Now.beat` for phones and the TV, from the worker's song-colours record (`derived/visual/{id}.json`: energy
// per bin and onset times) and the song's tempo. The tempo is the worker's when it sends one, else core's from the
// median inter-onset interval, folded into 70–180 and stored in `media.song_profile`.
// Relative imports only: server.ts reaches this.

import { foldBpm } from '../../contract/process/song-profile';
import type { BeatData } from '../../contract/state';
import type { Media } from '../../contract';
import { parseSongVisual, type SongVisual } from '../../tv/song-colours';

/** At most this many onsets go out at a time. */
export const ONSET_WINDOW = 64;
/** The onset window moves on once a minute, so a broadcast inside a minute sends the same beat. */
export const BEAT_REFRESH_MS = 60_000;

/** The median gap between onsets as a tempo, folded into 70–180; null with fewer than two onsets. */
export function bpmFromOnsets(onsetsMs: readonly number[]): number | null {
	const gaps: number[] = [];
	for (let i = 1; i < onsetsMs.length; i++) {
		const d = onsetsMs[i]! - onsetsMs[i - 1]!;
		if (d > 0) gaps.push(d);
	}
	if (!gaps.length) return null;
	gaps.sort((a, b) => a - b);
	const mid = gaps.length >> 1;
	const median = gaps.length % 2 ? gaps[mid]! : (gaps[mid - 1]! + gaps[mid]!) / 2;
	return foldBpm(60_000 / median);
}

/** The first 64 onsets at or after the start of the minute `positionMs` is in. */
export function onsetsAfter(onsetsMs: readonly number[], positionMs: number): number[] {
	const from = Math.floor(Math.max(0, positionMs) / BEAT_REFRESH_MS) * BEAT_REFRESH_MS;
	const i = onsetsMs.findIndex((t) => t >= from);
	return i < 0 ? [] : onsetsMs.slice(i, i + ONSET_WINDOW);
}

/** The energy envelope at 1 Hz: each second, the mean of the bins that start in it. */
export function energyPerSecond(v: SongVisual): number[] {
	const seconds = Math.ceil((v.energy.length * v.binMs) / 1000);
	const out: number[] = [];
	for (let s = 0; s < seconds; s++) {
		const from = Math.floor((s * 1000) / v.binMs);
		const to = Math.max(from + 1, Math.min(v.energy.length, Math.floor(((s + 1) * 1000) / v.binMs)));
		const bins = v.energy.slice(from, to);
		out.push(Math.round(bins.reduce((a, b) => a + b, 0) / bins.length));
	}
	return out;
}

/** Which minute's onset window a position is in. */
const minuteOf = (positionSec: number) => Math.floor(Math.max(0, positionSec * 1000) / BEAT_REFRESH_MS);

/** The song on stage's beat. `load` reads its record once when the stage moves to it, and `ready` broadcasts it. */
export class StageBeat {
	#mediaId: string | null = null;
	/** Read once per song: the onsets, the 1 Hz energy (worked out here, not per broadcast), the tempo and the colours. */
	#beat: { onsetsMs: number[]; energy: number[]; bpm: number | null; palette: string[] | null } | null = null;
	/** The minute whose onset window last went out, so the minute tick broadcasts only when it moves. */
	#sentMinute: number | null = null;
	readonly o: {
		read: (mediaId: string) => Promise<unknown>;
		/** The song's profile gained the tempo core worked out: write it down. */
		persist: (media: Media) => void;
		ready: () => void;
	};

	constructor(o: StageBeat['o']) {
		this.o = o;
	}

	load(media: Media | undefined): void {
		const id = media?.id ?? null;
		if (id === this.#mediaId) return;
		this.#mediaId = id;
		this.#beat = null;
		this.#sentMinute = null;
		if (!media) return;
		void this.o
			.read(media.id)
			.then((raw) => {
				const visual = parseSongVisual(raw);
				if (!visual || this.#mediaId !== media.id) return;
				let bpm = media.songProfile?.bpm ?? null;
				if (bpm === null) {
					bpm = bpmFromOnsets(visual.onsetsMs);
					if (bpm !== null && media.songProfile) {
						media.songProfile = { ...media.songProfile, bpm };
						this.o.persist(media);
					}
				}
				this.#beat = { onsetsMs: visual.onsetsMs, energy: energyPerSecond(visual), bpm, palette: visual.palette };
				this.o.ready();
			})
			// A song with no record, or a broken one, has no beat: the phones and the TV fall back to the room's hue.
			.catch(() => {});
	}

	get loaded(): boolean {
		return this.#beat !== null;
	}

	/** True when `positionSec` is in a minute whose onset window hasn't gone out yet: the minute tick's question. */
	moved(positionSec: number): boolean {
		return this.#beat !== null && minuteOf(positionSec) !== this.#sentMinute;
	}

	/** The room broadcast this position's window to every socket. Only a broadcast says so: one socket's snapshot
	 *  (a reconnect) is not everyone's. */
	markSent(positionSec: number): void {
		if (this.#beat) this.#sentMinute = minuteOf(positionSec);
	}

	/** Every onset of the song on stage (ms, in order): where a skip of a break snaps to (#5676). Empty until read. */
	onsetsMs(mediaId: string): readonly number[] {
		return mediaId === this.#mediaId ? (this.#beat?.onsetsMs ?? []) : [];
	}

	of(mediaId: string, positionSec: number): BeatData | undefined {
		if (mediaId !== this.#mediaId || !this.#beat) return undefined;
		const { onsetsMs, energy, bpm, palette } = this.#beat;
		return { bpm, onsetsMs: onsetsAfter(onsetsMs, positionSec * 1000), energy, ...(palette && { palette }) };
	}
}
