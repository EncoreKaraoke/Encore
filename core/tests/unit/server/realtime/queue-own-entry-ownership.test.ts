// guard: the room control (D-02's `line` lock) is about SOMEONE ELSE'S turn. Asking it about a singer's OWN turn
// would let a locked line refuse them their own song, so ownership is decided before the room is asked.
import { test, expect } from 'bun:test';
import type { HubDeps } from '$lib/server/realtime/hub';
import { LOCKED_REFUSAL, validateCommand } from '$lib/server/realtime/queue-refusals';
import type { RoomGate } from '$lib/server/rooms/room-gate';
import { AuthoritativeState } from '$lib/server/state/store';
import { EMPTY_SONG_PROFILE, type Media, type QueueEntry, type ClientCommand } from '$lib/contract';

const media = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'x',
	title: id,
	durationSec: 100,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: 'derived/stems/i-instrumental.flac',
	songProfile: EMPTY_SONG_PROFILE
});

const entry = (id: string, singerId: string): QueueEntry => ({
	id,
	mediaId: 'm1',
	singerId,
	status: 'queued',
	rotationSeq: 0,
	addedAt: 1
});

function harness(actorSingerId = 's-self') {
	const state = new AuthoritativeState();
	state.hydrate([entry('own1', actorSingerId), entry('other1', 's-other')], null);
	const deps: HubDeps = {
		state,
		publish: () => {},
		mediaById: new Map([['m1', media('m1')]]),
		actorSingerId
	};
	return deps;
}

const cmd = (op: ClientCommand['op']): ClientCommand => ({ clientOpId: 'c1', op });

// (1) Behavioural: today every joined singer holds every capability, so own AND other both succeed. This pins
// that the short-circuit did not accidentally hide the removal of someone else's entry.
test('with the current policy a singer may remove their OWN entry', () => {
	expect(validateCommand(cmd({ op: 'line.remove', id: 'own1' }), harness())).toBeNull();
});

test('with the current policy a singer may remove SOMEONE ELSE\u2019S entry (still reachable)', () => {
	expect(validateCommand(cmd({ op: 'line.remove', id: 'other1' }), harness())).toBeNull();
});

test('a singer may reorder their OWN picks among themselves', () => {
	expect(validateCommand(cmd({ op: 'line.move-mine', id: 'own1', toSeq: 0 }), harness())).toBeNull();
});

// D-38: `line.move-mine` is your own picks only; someone else's turn is moved with `line.move` under canRoom('line').
test('nobody may reorder SOMEONE ELSE\u2019S picks among themselves', () => {
	expect(validateCommand(cmd({ op: 'line.move-mine', id: 'other1', toSeq: 0 }), harness())).toBe(
		'only the singer can change this entry'
	);
});

// line.move is the CROSS-SINGER reorder, gated by canRoom('line') for every turn.
test('with the current policy a singer may line.move their OWN entry', () => {
	expect(validateCommand(cmd({ op: 'line.move', id: 'own1', toIdx: 0 }), harness())).toBeNull();
});

test('with the current policy a singer may line.move SOMEONE ELSE\u2019S entry across singers', () => {
	expect(validateCommand(cmd({ op: 'line.move', id: 'other1', toIdx: 0 }), harness())).toBeNull();
});

test('line.move rejects a non-integer toIdx at the seam', () => {
	expect(validateCommand(cmd({ op: 'line.move', id: 'own1', toIdx: 1.5 }), harness())).toBe('invalid toIdx: 1.5');
	expect(validateCommand(cmd({ op: 'line.move', id: 'own1', toIdx: NaN as number }), harness())).toBe(
		'invalid toIdx: NaN'
	);
});

test('line.move on an unknown entry rejects before any ownership/capability check', () => {
	expect(validateCommand(cmd({ op: 'line.move', id: 'ghost', toIdx: 0 }), harness())).toBe('unknown entry: ghost');
});

test('an unknown entry rejects before any ownership/capability check', () => {
	expect(validateCommand(cmd({ op: 'line.remove', id: 'ghost' }), harness())).toBe('unknown entry: ghost');
});

// D-02: with the host's `line` lock on, the room control refuses. Your own turn never asks it; someone else's
// turn asks it on remove and swap alike; `line.move` asks it for every turn, your own included (by design).
function locked(): HubDeps {
	return {
		...harness(),
		roomGate: (control) => (control === 'line' ? { ok: false, code: 'locked' } : { ok: true }) as RoomGate
	};
}

test('a locked line still lets a singer remove or swap their OWN turn', () => {
	expect(validateCommand(cmd({ op: 'line.remove', id: 'own1' }), locked())).toBeNull();
	expect(validateCommand(cmd({ op: 'line.swap', id: 'own1', mediaId: 'm1', keyShift: 0 }), locked())).toBeNull();
});

test("a locked line refuses removing or swapping SOMEONE ELSE'S turn, and every line.move", () => {
	expect(validateCommand(cmd({ op: 'line.remove', id: 'other1' }), locked())).toBe(LOCKED_REFUSAL);
	expect(validateCommand(cmd({ op: 'line.swap', id: 'other1', mediaId: 'm1', keyShift: 0 }), locked())).toBe(
		LOCKED_REFUSAL
	);
	expect(validateCommand(cmd({ op: 'line.move', id: 'own1', toIdx: 0 }), locked())).toBe(LOCKED_REFUSAL);
});

test('an unknown entry is refused by name even under a lock, so a ghost id is never a permission answer', () => {
	expect(validateCommand(cmd({ op: 'line.remove', id: 'ghost' }), locked())).toBe('unknown entry: ghost');
});
