// #3892: a crate's `move` takes `toIndex` in the crate as the wire shows it (items whose song left the library are
// dropped and the rest renumbered 0..n-1 by `build`), so it is mapped to the stored list, which still holds the gone
// items. Before, with a gone song ahead of it, a move landed one place off, or not at all.
import { expect, test } from 'bun:test';
import type { CratesDeps } from '$lib/server/crates/deps';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { Crates } from '$lib/server/crates/repository';
import { applyItemsOp, crateOf } from '$lib/server/crates/service';
import { createSigner } from '$lib/server/signed-token';

const T = Date.parse('2026-12-05T22:00:00Z');

function setup() {
	const crates = new Crates(
		seedRows(migratedDb(), { media: ['A', 'B', 'C', 'D'], participants: ['sam', 'theo'], room: 'room-1' })
	);
	const media = (id: string) => ({
		id,
		title: id,
		artist: 'x',
		durationSec: 180,
		stemStatus: 'ready',
		instrumentalRef: `${id}.m4a`
	});
	const mediaById = new Map(['A', 'B', 'C', 'D'].map((id) => [id, media(id)]));
	const app = {
		crates,
		mediaById,
		pendingDeletes: new Set<string>(),
		state: { entries: [] as Record<string, unknown>[] },
		jobs: { songFailed: () => false },
		workerHub: { canMake: () => true },
		now: () => T,
		signer: createSigner(),
		activeRoomId: 'room-1',
		rooms: { featured: () => ({ crateId: null, by: null }) },
		singers: { byId: () => null }
	} as unknown as CratesDeps;
	const row = crates.create('room-1', 'Belters', null, 'sam', T);
	for (const id of ['A', 'B', 'C', 'D']) crates.addItem(row.id, id, T);
	return { app, row, mediaById };
}

const order = (app: CratesDeps, row: Parameters<typeof crateOf>[1], viewer = 'sam') =>
	crateOf(app, row, viewer).items.map((i) => i.songId);
const itemOf = (app: CratesDeps, row: Parameters<typeof crateOf>[1], songId: string) =>
	crateOf(app, row, 'sam').items.find((i) => i.songId === songId)!;

test('move to a shown index lands there when a gone song sits ahead of it', () => {
	const { app, row, mediaById } = setup();
	// Song A leaves the library: the crate shows B, C, D at 0, 1, 2.
	mediaById.delete('A');
	expect(order(app, row)).toEqual(['B', 'C', 'D']);
	// Drag B one place down, to the shown index 1.
	const r = applyItemsOp(app, row, { op: 'move', itemId: itemOf(app, row, 'B').id, toIndex: 1 }, 'sam');
	expect(r.ok).toBe(true);
	expect(order(app, row)).toEqual(['C', 'B', 'D']);
});

test('move to the last shown index is accepted when a gone song sits ahead of it', () => {
	const { app, row, mediaById } = setup();
	mediaById.delete('A');
	applyItemsOp(app, row, { op: 'move', itemId: itemOf(app, row, 'B').id, toIndex: 2 }, 'sam');
	expect(order(app, row)).toEqual(['C', 'D', 'B']);
});

test('a move past the last shown index is a bad request, though the stored list is longer', () => {
	const { app, row, mediaById } = setup();
	mediaById.delete('A');
	const op = { op: 'move', itemId: itemOf(app, row, 'B').id, toIndex: 3 } as const;
	expect(applyItemsOp(app, row, op, 'sam')).toMatchObject({ ok: false, status: 400 });
	expect(order(app, row)).toEqual(['B', 'C', 'D']);
});

test("#4544: another singer's Surprise ahead counts as gone for this phone's move, not for its singer's", () => {
	const { app, row } = setup();
	app.state.entries.push({ id: 'e-1', singerId: 'theo', mediaId: 'A', status: 'queued', surprise: true } as never);
	expect(order(app, row)).toEqual(['B', 'C', 'D']);
	expect(order(app, row, 'theo')).toEqual(['A', 'B', 'C', 'D']);
	applyItemsOp(app, row, { op: 'move', itemId: itemOf(app, row, 'B').id, toIndex: 1 }, 'sam');
	expect(order(app, row)).toEqual(['C', 'B', 'D']);
});
