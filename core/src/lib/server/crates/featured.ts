// The featured crate (03 D-09, DL-BLD-56): one at a time, first on every phone and on the TV. A crate featured by
// hand stays through every phase change; a phase start only replaces one the phases featured, or an empty slot.
// See docs/SERVER.md#crates.
import type { EncoreApp } from '../app';
import type { Phase } from '../../contract';
import { browsable, roomCrates } from './service';

/** The phase's linked crate that guests can see, first in the room's order; null when it has none. */
export function phaseCrate(app: EncoreApp, phase: Phase): string | null {
	return roomCrates(app, undefined).find((c) => c.phase === phase && browsable(c))?.id ?? null;
}

/** Feature `crateId` by hand, or stop featuring (null). Stopping a hand pick lets the current phase's linked crate
 *  take over; stopping the phase's own pick leaves the slot empty until the next phase starts. */
export function featureByHand(app: EncoreApp, crateId: string | null, singerId: string): void {
	const room = app.activeRoomId;
	if (crateId) return app.rooms.setFeatured(room, crateId, singerId, app.now());
	if (app.rooms.featured(room).by !== null) unfeatureHand(app);
	else app.rooms.setFeatured(room, null, null, app.now());
}

/** A hand pick stops: the current phase's linked crate takes over (or none). */
export function unfeatureHand(app: EncoreApp): void {
	app.rooms.setFeatured(app.activeRoomId, phaseCrate(app, app.phases.view().phase), null, app.now());
}

/** A phase started: feature its linked crate (or none) unless a crate is featured by hand. True when it changed. */
export function featureForPhase(app: EncoreApp, phase: Phase): boolean {
	const now = app.rooms.featured(app.activeRoomId);
	if (now.by) return false;
	const next = phaseCrate(app, phase);
	if (next === now.crateId) return false;
	app.rooms.setFeatured(app.activeRoomId, next, null, app.now());
	return true;
}

/** The featured crate was hidden or deleted: it stops being featured, and the phase's linked crate takes over. */
export function unfeatureIf(app: EncoreApp, crateId: string): boolean {
	if (app.rooms.featured(app.activeRoomId).crateId !== crateId) return false;
	app.rooms.setFeatured(app.activeRoomId, null, null, app.now());
	featureForPhase(app, app.phases.view().phase);
	return true;
}

/** D-09 C-12 E: four starter names for an empty Crates page, none a crate the room already has.
 *  shortcut: the fixed fallback list only; names from library tags and history wait for a tag source. */
const STARTERS = ['Belters', 'Duets', 'Warm-up', 'Last call'];
export function starterNames(app: EncoreApp): { name: string }[] {
	const taken = new Set(app.crates.list(app.activeRoomId).map((c) => c.name.toLowerCase()));
	return STARTERS.filter((n) => !taken.has(n.toLowerCase())).map((name) => ({ name }));
}
