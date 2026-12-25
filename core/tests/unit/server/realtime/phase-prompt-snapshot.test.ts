// DL-BLD-67 (D-22, D-34): every phone sees a phase prompt is out; only the person it asks sees that it asks them.
import { test, expect } from 'bun:test';
import { buildRoomSnapshot, type Sync } from '$lib/server/realtime/room-snapshot';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import { AuthoritativeState } from '$lib/server/state/store';
import type { PhaseView } from '$lib/server/realtime/phases';
import type { PublicSinger } from '$lib/contract';
import { factsFor, nothingSung, WARMUP } from './room-facts';

const T0 = 1_800_000_000_000;
const SINGERS: PublicSinger[] = ['maya', 'theo'].map((id, i) => ({
	id,
	displayName: id,
	slot: 1,
	color: '#e5484d',
	joinedAt: 1_000 + i
}));
const sync: Sync = { type: 'queue:sync', rev: 1, entries: [], singers: SINGERS, media: [], online: ['maya', 'theo'] };
const ask = {
	to: 'peak' as const,
	askedAt: new Date(T0).toISOString(),
	switchesAt: new Date(T0 + 60_000).toISOString(),
	askedOf: { singerId: 'maya' }
};
const phase: PhaseView = { phase: 'warmup', mode: 'auto', lastCall: false, since: T0, pending: ask, heldUntil: null };
const snap = (viewer: string | undefined, p: PhaseView | undefined) =>
	buildRoomSnapshot(
		sync,
		new AuthoritativeState().playback,
		factsFor({
			roomId: 'r1',
			code: 'ABC123',
			viewer,
			tvStatus: 'ok',
			now: T0,
			cheers: EMPTY_CHEERS,
			phase: p ?? WARMUP,
			started: true,
			canKey: true,
			cap: 20,
			recap: nothingSung(2)
		})
	);

test('RoomView.phasePending never names the person asked, on any phone or the TV', () => {
	for (const viewer of ['maya', 'theo', undefined]) {
		expect(snap(viewer, phase).room.phasePending).toEqual({
			to: 'peak',
			askedAt: ask.askedAt,
			switchesAt: ask.switchesAt
		});
	}
});

test('the asked person’s MeView.phasePrompt carries askedOf, so a reload rebuilds their prompt; nobody else has one', () => {
	expect(snap('maya', phase).me.phasePrompt).toEqual(ask);
	// Null, not absent, on every other singer: a resume merges `me`, so a missing key would keep an answered prompt.
	expect(snap('theo', phase).me.phasePrompt).toBeNull();
	expect(snap(undefined, phase).me.phasePrompt).toBeUndefined();
	expect(snap('maya', { ...phase, pending: null }).me.phasePrompt).toBeNull();
	expect(snap('maya', { ...phase, pending: null }).room.phasePending).toBeNull();
});

test('a resume after the prompt is answered carries phasePrompt: null in its me', () => {
	const me = snap('maya', { ...phase, pending: null }).me;
	expect('phasePrompt' in me && me.phasePrompt).toBeNull();
});

test('DL-BLD-66: a room with no phase facts yet reads as warm-up', () => {
	expect(snap('theo', undefined).room.phase).toBe('warmup');
});
