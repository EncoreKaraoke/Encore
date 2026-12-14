// D-13: the served room's setup checks, kept built so every snapshot reads them at no cost, rebuilt on a timer and
// after every check action, and pushed as `room.patch {checks, boxWarnings}` when they change. See
// docs/SERVER.md#setup-checks.
import type { ChecksDeps } from './deps';
import type { DB } from '../db/index';
import type { Check, CheckId } from '../../contract';
import { ALMOST_FULL_SONGS, buildChecks, type CheckFacts, type SoundState } from './build';
import { gatherFacts } from './facts';
import { CheckState } from './repository';

/** "Checks keep running all night" (H-04): how often they are rebuilt with nobody asking. */
export const CHECKS_EVERY_MS = 15_000;
/** How far the free space moves before the space check's figure changes. */
const SPACE_STEP_BYTES = 1e9;
/** One recheck per check this often. */
export const RECHECK_EVERY_MS = 5_000;
/** T-08 §1: the test screen shows until the sound check is answered, or this long. */
export const SOUND_TEST_MS = 30_000;

export class RoomChecks {
	readonly marks: CheckState;
	#list: Check[] = [];
	#space: CheckFacts['space'] = null;
	#sound: SoundState = 'untested';
	#recheckAt: number | null = null;
	// shortcut: in memory, so a core restart forgets it until the next join; persist it if restarts mid-night matter.
	#remotePhone = false;
	#testEndsAt: number | null = null;
	#lastAsk = new Map<CheckId, number>();
	#lastAdminAsk = new Map<CheckId, number>();
	#gather: typeof gatherFacts;

	/** `gather` is for tests: the live facts read the disk, the workers and the TV. */
	constructor(db: DB, gather: typeof gatherFacts = gatherFacts) {
		this.marks = new CheckState(db);
		this.#gather = gather;
	}

	/** The space figure the room last saw, as the check says it (A-06's Room for songs, #4991); null until it is read. */
	space(): CheckFacts['space'] {
		return this.#space;
	}

	/** The last built list, with the admin's details; empty until the first refresh. */
	list(): Check[] {
		return this.#list;
	}

	/** Rebuilds the list; a check that reports ready forgets who hid it. Pushes the change, if any, to the room. */
	async refresh(app: ChecksDeps): Promise<Check[]> {
		if (await this.rebuild(app)) app.outbox.roomChanged();
		return this.#list;
	}

	/** Rebuilds the list without telling the room; true when it changed, for a caller whose own broadcast carries it. */
	async rebuild(app: ChecksDeps): Promise<boolean> {
		const facts = await this.#gather(app, this.#sound, this.#recheckAt);
		facts.space = this.#heldSpace(facts.space);
		facts.remotePhone = this.#remotePhone;
		const roomId = app.activeRoomId;
		const marks = this.marks.marks(roomId);
		const next = buildChecks(facts, marks);
		for (const ch of next) if (ch.state === 'ready' && marks.has(ch.id)) this.marks.clear(roomId, ch.id);
		// lastChecked moves on every build; alone it is no reason to tell the room, nor to ride on its next broadcast.
		// shortcut: so it reads when the list last changed; if H-04's "Last checked" must be fresher, push it on its own.
		if (JSON.stringify(next.map(still)) === JSON.stringify(this.#list.map(still))) return false;
		this.#list = next;
		return true;
	}

	/** The space figure the room last saw, kept while the disk only drifts (#4246: a busy disk moved it 0.1 GB a
	 *  minute, which was a `room.patch` to every phone). A new one shows once it moves SPACE_STEP_BYTES, or the check
	 *  turns red or back. */
	#heldSpace(next: CheckFacts['space']): CheckFacts['space'] {
		const shown = this.#space;
		const full = (s: NonNullable<CheckFacts['space']>) => s.songs < ALMOST_FULL_SONGS;
		if (shown && next && Math.abs(next.freeBytes - shown.freeBytes) < SPACE_STEP_BYTES && full(next) === full(shown))
			return shown;
		return (this.#space = next);
	}

	/** False when this check was rechecked under RECHECK_EVERY_MS ago. */
	mayRecheck(id: CheckId, now: number): boolean {
		const last = this.#lastAsk.get(id);
		if (last !== undefined && now - last < RECHECK_EVERY_MS) return false;
		this.#lastAsk.set(id, now);
		return true;
	}

	/** D-14: false when someone asked the admin about this check under RECHECK_EVERY_MS ago. */
	mayAskAdmin(id: CheckId, now: number): boolean {
		const last = this.#lastAdminAsk.get(id);
		if (last !== undefined && now - last < RECHECK_EVERY_MS) return false;
		this.#lastAdminAsk.set(id, now);
		return true;
	}

	/** #5273: a phone joined from another machine, which proves phones can reach the box. Rebuilds once, the first time. */
	async phoneJoined(app: ChecksDeps): Promise<void> {
		if (this.#remotePhone) return;
		this.#remotePhone = true;
		await this.refresh(app);
	}

	/** Every connected karaoke maker runs its lyrics check now. */
	askMakers(app: ChecksDeps): void {
		this.#recheckAt = app.now();
		app.workerHub.recheck();
	}

	/** A test tone played at `now`: the TV shows T-08 until the answer or SOUND_TEST_MS, a second test restarting it. */
	soundAsked(now: number): void {
		this.#sound = 'asked';
		this.#testEndsAt = now + SOUND_TEST_MS;
	}

	/** The answer to a test, or a change of mind after one. False while untested: no chime has played on this output
	 *  (or a new output reset it), so there is nothing to answer (#5034). */
	soundHeard(heard: boolean): boolean {
		if (this.#sound === 'untested') return false;
		this.#sound = heard ? 'heard' : 'not-heard';
		this.#testEndsAt = null;
		return true;
	}

	/** A new audio output (D-43): the room tests the sound again. */
	soundUntested(): void {
		this.#sound = 'untested';
		this.#testEndsAt = null;
	}

	/** When T-08's window closes, or null when no test is waiting for its answer. */
	testEndsAt(): number | null {
		return this.#testEndsAt;
	}
}

const still = ({ lastChecked: _, ...rest }: Check) => rest;
