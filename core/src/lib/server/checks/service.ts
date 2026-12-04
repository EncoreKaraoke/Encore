// D-13: the served room's setup checks, kept built so every snapshot reads them at no cost, rebuilt on a timer and
// after every check action, and pushed as `room.patch {checks, boxWarnings}` when they change. See
// docs/SERVER.md#setup-checks.
import type { EncoreApp } from '../app';
import type { DB } from '../db/index';
import type { Check, CheckId, NeedsYouItem } from '../../contract';
import { buildChecks, type SoundState } from './build';
import { gatherFacts } from './facts';
import { askItemId, askItems, NeedsYouSeen } from './needs-you';
import { CheckState } from './repository';

/** "Checks keep running all night" (H-04): how often they are rebuilt with nobody asking. */
export const CHECKS_EVERY_MS = 15_000;
/** One recheck per check this often. */
export const RECHECK_EVERY_MS = 5_000;

export class RoomChecks {
	readonly marks: CheckState;
	readonly seen: NeedsYouSeen;
	#list: Check[] = [];
	#sound: SoundState = 'untested';
	#recheckAt: number | null = null;
	#lastAsk = new Map<CheckId, number>();
	#gather: typeof gatherFacts;

	/** `gather` is for tests: the live facts read the disk, the workers and the TV. */
	constructor(db: DB, gather: typeof gatherFacts = gatherFacts) {
		this.marks = new CheckState(db);
		this.seen = new NeedsYouSeen(db);
		this.#gather = gather;
	}

	/** The served room's open asks for the admin's Needs you (D-14). */
	needsYou(app: EncoreApp): NeedsYouItem[] {
		const nameOf = (singerId: string) => app.singers.byId(singerId)?.displayName ?? '';
		return askItems(this.marks.marks(app.activeRoomId), this.seen, nameOf);
	}

	/** The last built list, with the admin's details; empty until the first refresh. */
	list(): Check[] {
		return this.#list;
	}

	/** Rebuilds the list; a check that reports ready forgets who hid it and who asked, so its Needs you item clears
	 *  itself. Pushes the change, if any, to the room. */
	async refresh(app: EncoreApp): Promise<Check[]> {
		const facts = await this.#gather(app, this.#sound, this.#recheckAt);
		const roomId = app.activeRoomId;
		const marks = this.marks.marks(roomId);
		const next = buildChecks(facts, marks);
		for (const ch of next)
			if (ch.state === 'ready' && marks.has(ch.id)) {
				this.marks.clear(roomId, ch.id);
				this.seen.unsee(askItemId(ch.id));
			}
		// lastChecked moves on every build; alone it is no reason to tell the room, nor to ride on its next broadcast.
		// shortcut: so it reads when the list last changed; if H-04's "Last checked" must be fresher, push it on its own.
		if (JSON.stringify(next.map(still)) === JSON.stringify(this.#list.map(still))) return this.#list;
		this.#list = next;
		app.roomChanged?.();
		return next;
	}

	/** False when this check was rechecked under RECHECK_EVERY_MS ago. */
	mayRecheck(id: CheckId, now: number): boolean {
		const last = this.#lastAsk.get(id);
		if (last !== undefined && now - last < RECHECK_EVERY_MS) return false;
		this.#lastAsk.set(id, now);
		return true;
	}

	/** Every connected karaoke maker runs its lyrics check now. */
	askMakers(app: EncoreApp): void {
		this.#recheckAt = app.now();
		app.workerHub.recheck();
	}

	soundAsked(): void {
		this.#sound = 'asked';
	}

	soundHeard(heard: boolean): void {
		this.#sound = heard ? 'heard' : 'not-heard';
	}
}

const still = ({ lastChecked: _, ...rest }: Check) => rest;
