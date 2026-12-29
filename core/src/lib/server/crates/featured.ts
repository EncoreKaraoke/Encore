// The featured crate (03 D-09, DL-BLD-56): one at a time, first on every phone and on the TV. A crate featured by
// hand stays through every phase change; a phase start only replaces one the phases featured, or an empty slot.
// See docs/SERVER.md#crates.
import type { CratesDeps } from './deps';
import type { Phase } from '../../contract';
import type { SeeAllShelfId } from '../../contract/shelves';
import { perApp } from '../per-app';
import type { CrateRow } from './repository';
import { browsable, roomCrates, UNDO_MS } from './service';

const RESTORE_USE = 'crate.restore';

/** The crate the featured slot last lost, per rooms store (#5020). In memory: a restart forgets it, as it does the
 *  toast. */
const lastOff = perApp('featured.lastOff', (): { off?: { room: string; crateId: string; at: number } } => ({}));

/** Every write of the featured slot goes through here: a crate it takes off (by hand, a hide or delete, a phase
 *  change, a delete's Undo) is the room's last take-off, so `restore` matches only that one. */
export function setFeaturedSlot(app: CratesDeps, crateId: string | null, by: string | null): void {
	const room = app.activeRoomId;
	const was = app.rooms.featured(room).crateId;
	app.rooms.setFeatured(room, crateId, by, app.now());
	if (was && was !== crateId) lastOff(app.rooms).off = { room, crateId: was, at: app.now() };
}

/** `restore: true` puts back only the crate the room last took off, within its Undo window; it is then used up. */
export function takeRestore(app: CratesDeps, crateId: string): boolean {
	const { off } = lastOff(app.rooms);
	if (!off || off.room !== app.activeRoomId || off.crateId !== crateId || app.now() - off.at > UNDO_MS) return false;
	lastOff.drop(app.rooms);
	return true;
}

/** The phase's linked crate that guests can see, first in the room's order; null when it has none. */
export function phaseCrate(app: CratesDeps, phase: Phase): string | null {
	return roomCrates(app, undefined).find((c) => c.phase === phase && browsable(c))?.id ?? null;
}

/** Feature `crateId` by hand, or stop featuring (null). Stopping a hand pick lets the current phase's linked crate
 *  take over; stopping the phase's own pick leaves the slot empty until the next phase starts. */
export function featureByHand(app: CratesDeps, crateId: string | null, singerId: string): void {
	if (crateId) {
		// #6231: one thing featured at a time, so a crate by hand ends a featured shelf.
		app.rooms.setFeaturedShelf(app.activeRoomId, null);
		return setFeaturedSlot(app, crateId, singerId);
	}
	if (app.rooms.featured(app.activeRoomId).by !== null) unfeatureHand(app);
	else setFeaturedSlot(app, null, null);
}

/** #6231: feature a built-in shelf by hand, or stop (null). A crate featured by hand stops, so the shelf alone leads;
 *  the phase's linked crate takes the slot back, after the shelf. */
export function featureShelf(app: CratesDeps, shelf: SeeAllShelfId | null): void {
	if (shelf && app.rooms.featured(app.activeRoomId).by !== null) unfeatureHand(app);
	app.rooms.setFeaturedShelf(app.activeRoomId, shelf);
}

/** A hand pick stops: the current phase's linked crate takes over (or none). */
export function unfeatureHand(app: CratesDeps): void {
	setFeaturedSlot(app, phaseCrate(app, app.phases.view().phase), null);
}

/** A phase started: feature its linked crate (or none) unless a crate is featured by hand. True when it changed. */
export function featureForPhase(app: CratesDeps, phase: Phase): boolean {
	const now = app.rooms.featured(app.activeRoomId);
	if (now.by) return false;
	const next = phaseCrate(app, phase);
	if (next === now.crateId) return false;
	setFeaturedSlot(app, next, null);
	return true;
}

/** The featured crate was hidden or deleted: it stops being featured, and the phase's linked crate takes over. */
export function unfeatureIf(app: CratesDeps, crateId: string): boolean {
	if (app.rooms.featured(app.activeRoomId).crateId !== crateId) return false;
	setFeaturedSlot(app, null, null);
	featureForPhase(app, app.phases.view().phase);
	return true;
}

/** D-09 C-12 E: four starter names for an empty Crates page, none a crate the room already has.
 *  shortcut: the fixed fallback list only; names from library tags and history wait for a tag source. */
const STARTERS = ['Belters', 'Duets', 'Warm-up', 'Last call'];
export function starterNames(app: CratesDeps): { name: string }[] {
	const taken = new Set(app.crates.list(app.activeRoomId).map((c) => c.name.toLowerCase()));
	return STARTERS.filter((n) => !taken.has(n.toLowerCase())).map((name) => ({ name }));
}

/** What a restore token carries: the crate, and when it was the featured one, who featured it and what took the slot. */
interface Restore {
	id: string;
	featured?: { by: string | null; next: string | null };
}

/** Soft-delete the room's crate and stop featuring it; the token brings it back within UNDO_MS. Null when there is no
 *  such crate. */
export function deleteCrate(app: CratesDeps, id: string): { undo: string; row: CrateRow } | null {
	const room = app.activeRoomId;
	const was = app.rooms.featured(room);
	const row = app.crates.remove(room, id, app.now());
	if (!row) return null;
	unfeatureIf(app, id);
	const data: Restore =
		was.crateId === id ? { id, featured: { by: was.by, next: app.rooms.featured(room).crateId } } : { id };
	return { undo: app.signer.sign(RESTORE_USE, data, UNDO_MS), row };
}

/** Undo a delete: the crate, its items and, D-42, its featured state, when nothing else has been featured since. Null
 *  for an expired, used, forged or another crate's token. */
export function restoreCrate(app: CratesDeps, id: string, token: unknown): CrateRow | null {
	const data = app.signer.take<Restore>(token, RESTORE_USE, (t) => t.id === id);
	if (!data) return null;
	const row = app.crates.restore(app.activeRoomId, id, app.now());
	const f = data.featured;
	if (row && f && app.rooms.featured(app.activeRoomId).crateId === f.next) setFeaturedSlot(app, id, f.by);
	return row;
}
