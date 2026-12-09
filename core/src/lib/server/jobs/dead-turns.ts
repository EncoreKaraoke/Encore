// The dead-turn reader: a queued entry is dead iff `!readyToSing(media)` and no outstanding job can still close the
// gate. It reads the `jobs` ledger and writes nothing; why it is a reader and not a state is in docs/SERVER.md
// ("The dead turn").

import type { Media, QueueEntry } from '../../contract';
import { isWaiting, readyToSing } from '../../contract';

/** One queued turn the rotation can never play. Per ENTRY, not per media: a media can hold many turns (one
 *  holds ten on the owner's copy), and the holder is what a notice or an operator line needs to name. */
export interface DeadTurn {
	entryId: string;
	mediaId: string;
	/** The singer holding the turn — the one party who asked for this song and will never hear it. */
	singerId: string;
}

/**
 * The dead turns among `entries`, in the order given (rotation order at the caller).
 *
 * SCOPED BY THE ENTRIES, never by the catalog, and that is the perf shape as much as the semantics: the
 * question is only ever asked about media a QUEUED ENTRY points at (~300 entries over ~80 media on the
 * owner's copy), where the catalog is far larger and a dead media nobody queued costs nobody a turn.
 */
export function deadTurns(
	entries: readonly QueueEntry[],
	mediaById: ReadonlyMap<string, Media>,
	hasOutstandingJob: (mediaId: string) => boolean
): DeadTurn[] {
	const dead: DeadTurn[] = [];
	for (const entry of entries) {
		// 'playing' is being sung right now and 'done' is pruned on the next op, so neither is a turn the
		// rotation is still holding. Written as the positive test rather than `!isTerminal(e)`, which admits
		// 'playing': the claim is about what the rotation WILL play.
		if (!isWaiting(entry)) continue;
		const media = mediaById.get(entry.mediaId);
		// A media missing from the catalog cannot be ASKED whether it is singable, so it is not provably
		// dead. The hub validates every add against
		// this map, so this is a torn-state case rather than a normal one.
		if (!media) continue;
		if (readyToSing(media)) continue;
		if (hasOutstandingJob(entry.mediaId)) continue;
		dead.push({ entryId: entry.id, mediaId: entry.mediaId, singerId: entry.singerId });
	}
	return dead;
}

/**
 * The memory a PERIODIC caller needs: two sets, no clock, no constant.
 *
 * TWO CONSECUTIVE PASSES BEFORE A MEDIA COUNTS AS NEWLY DEAD: a grace with no constant to defend, the
 * `#unservableSince` discipline in worker-hub minus its TTL (docs/SERVER.md, "The dead turn").
 *
 * ANNOUNCE-ONCE, for the reason the membership sweep gives in server.ts — "Comparing against the last
 * broadcast keeps a quiet room's sweep silent." Without it a 3 s tick re-announces the same turns every 3 s
 * forever. PRUNING IS ONE RULE, not three hooks: a media absent from the current pass leaves both sets,
 * which covers every way it can stop being dead (a retry landing, the entry removed, the media deleted) and
 * lets a turn that dies AGAIN after a retry announce again.
 *
 * THE FIRST PASS IS ADOPTED SILENTLY, and that is a deliberate asymmetry rather than an oversight. A turn
 * already dead when this process starts is by definition pre-existing: announcing it would print the whole
 * standing population at boot (~100 turns on the owner's copy) as if it had just happened. The standing
 * population is a CENSUS, reported once at boot by the caller; this watch answers "what died while we were
 * watching".
 *
 * STEPPED ON EVERY PASS, INCLUDING ONE WITH NOTHING DEAD IN IT, which is a requirement this class places on
 * its caller rather than something it can enforce. The prune above is the only thing that lets a media
 * announce twice, and it only runs when `step` runs: a caller that returns early on an empty queue freezes
 * both sets instead of clearing them, so a song announced dead, drained from the queue, then re-queued and
 * still dead is never announced again.
 */
export class DeadTurnWatch {
	/** Seen dead on the last pass but not yet on two consecutive ones. */
	#pending = new Set<string>();
	/** Already announced, and still dead. Disjoint from `#pending`. */
	#announced = new Set<string>();
	#adopted = false;

	/** Advance one pass. Returns the media ids that became newly dead, in iteration order of the input. */
	step(deadMediaIds: Iterable<string>): string[] {
		const dead = deadMediaIds instanceof Set ? deadMediaIds : new Set(deadMediaIds);
		// PRUNE FIRST, so a media that recovered and died again starts over from pending rather than being
		// suppressed by a stale announcement.
		this.#pending = intersect(this.#pending, dead);
		this.#announced = intersect(this.#announced, dead);
		if (!this.#adopted) {
			this.#adopted = true;
			this.#announced = new Set(dead);
			return [];
		}
		const newly: string[] = [];
		for (const mediaId of dead) {
			if (this.#announced.has(mediaId)) continue;
			if (this.#pending.delete(mediaId)) {
				this.#announced.add(mediaId);
				newly.push(mediaId);
			} else {
				this.#pending.add(mediaId);
			}
		}
		return newly;
	}
}

function intersect(held: Set<string>, present: ReadonlySet<string>): Set<string> {
	const kept = new Set<string>();
	for (const id of held) if (present.has(id)) kept.add(id);
	return kept;
}
