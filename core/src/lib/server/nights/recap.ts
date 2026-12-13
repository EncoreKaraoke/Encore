// D-17: the room's recap totals and each phone's own songs tonight, from one pass over tonight's turns through the
// shared recapOf(). The TV and phones never compute it. See docs/SERVER.md#the-recap.

import { signColourOf, type Media } from '../../contract';
import type { PersonRef } from '../../contract/roles';
import type { MyPerformanceTonight, RecapSong, RecapTotals } from '../../contract/state';
import { myTonightOf, recapOf, type SungEntry } from '../../party/derive';
import type { NightsDeps } from './deps';
import { perApp } from '../per-app';
import { SUNG_MIN_PLAY_MS, UNKEPT_HOLD_MS, type HistoryOwner, type RecapTurn } from './repository';
import { tonightPlays } from './tonight';

/** DL-BLD-59, as the `#sung` SQL reads it: finished, or skipped / ended early after SUNG_MIN_PLAY_MS. Never failed, and never
 *  cut by End the night (#5357). */
export function countsAsSung(t: Pick<RecapTurn, 'end' | 'startedAt' | 'endedAt'>): boolean {
	return t.end === 'finished' || (t.end === 'skipped' && t.endedAt - t.startedAt >= SUNG_MIN_PLAY_MS);
}

/** A song as the recap carries it, from its media row, in its one colour (#3960). shortcut: no `artId` until D-36. */
export function recapSongOf(id: string, m: Pick<Media, 'title' | 'artist'> | undefined): RecapSong {
	return { id, title: m?.title ?? '', artist: m?.artist ?? '', signColour: signColourOf(id) };
}

export interface RecapInputs {
	/** The room's turns over the lookback, oldest first, kept and unkept. */
	turns: RecapTurn[];
	/** People here now. */
	here: number;
	now: number;
	/** Whether this singer, or their kept person, keeps their nights (`night_opt_outs`). */
	keeps: (owner: HistoryOwner) => boolean;
	song: (mediaId: string) => RecapSong;
	/** Sang before tonight: by person once kept, else by singer. */
	sangBefore: (owner: HistoryOwner, before: number) => boolean;
}

export interface RecapPass {
	recap: RecapTotals;
	/** `MeView.tonight` for one singer, from the same entries. */
	mine: (singerId: string) => MyPerformanceTonight[];
}

/** One pass: tonight's run of turns, the ones that count as sung, who opted out, then the totals and your songs. */
export function recapPass(inputs: RecapInputs): RecapPass {
	const night = tonightPlays(
		inputs.turns.map((t) => ({ ...t, at: t.startedAt })),
		inputs.now
	);
	const sung = night.filter(countsAsSung);
	const owners = new Map<string, HistoryOwner>();
	const hidden = new Set<string>();
	for (const t of sung) {
		const singer = { singerId: t.singerId, personId: t.personId };
		owners.set(t.singerId, singer);
		if (t.unkept || !inputs.keeps(singer)) hidden.add(t.singerId);
		if (t.partnerSingerId) {
			const partner = { singerId: t.partnerSingerId, personId: t.partnerPersonId };
			owners.set(t.partnerSingerId, partner);
			if (!inputs.keeps(partner)) hidden.add(t.partnerSingerId);
		}
	}
	const ref = (singerId: string): PersonRef => ({ singerId });
	const entries: SungEntry[] = sung.map((t) => ({
		turnId: t.entryId,
		songId: t.mediaId,
		song: inputs.song(t.mediaId),
		singer: ref(t.singerId),
		partner: t.partnerSingerId ? ref(t.partnerSingerId) : null,
		cheers: t.cheers
	}));
	const start = night[0]?.startedAt ?? inputs.now;
	const firstsOf = (ids: string[]) => ids.filter((id) => !inputs.sangBefore(owners.get(id)!, start));
	return {
		recap: recapOf(entries, inputs.here, firstsOf, hidden),
		mine: (singerId) => myTonightOf(entries, singerId, hidden)
	};
}

const memo = perApp('recap.memo', (): { last?: { key: string; here: number; pass: RecapPass } } => ({}));

/** The room's pass now, rebuilt only when a turn is written, someone opts in or out, the headcount moves, or a
 *  minute passes (a night ends by time): every socket's snapshot of one broadcast reads the same one. `here` is the
 *  people in the room (here and away); a route leaves it out and gets the room channel's last count. */
export function recapNow(app: NightsDeps, here = memo(app.nights).last?.here ?? 0): RecapPass {
	const now = app.now();
	const key = `${app.nights.version}|${app.activeRoomId}|${here}|${Math.floor(now / 60_000)}`;
	const hit = memo(app.nights).last;
	if (hit?.key === key) return hit.pass;
	// Tonight starts at the room's last End the night (#4880); the turn it stopped started before, so stays in that night.
	const closed = app.nights.closedAt(app.activeRoomId) ?? -Infinity;
	const pass = recapPass({
		turns: app.nights.recapTurns(app.activeRoomId, now - UNKEPT_HOLD_MS).filter((t) => t.startedAt >= closed),
		here,
		now,
		keeps: (o) => app.nights.isRecording([o.singerId, o.personId]),
		song: (id) => recapSongOf(id, app.mediaById.get(id)),
		sangBefore: (o, before) => app.nights.sangBefore(o, before)
	});
	memo(app.nights).last = { key, here, pass };
	return pass;
}
