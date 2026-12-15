// ENC-API-065 (D-22, OPEN-P1): night phases. Auto suggests from the clock, prompts the host (else whoever turned
// auto on, else nobody: it just switches), switches after 1 min, "Not yet" holds 20 min, never mid-song.
import { describe, expect, test } from 'bun:test';
import type { PersonRef } from '$lib/contract/roles';
import type { StoredPhase } from '$lib/server/rooms/repository';
import { AuthoritativeState } from '$lib/server/state/store';
import {
	HOLD_MS,
	PROMPT_MS,
	clockPhase,
	createPhases,
	minutesIn,
	phaseState,
	phaseZone,
	roomPhoneZone
} from '$lib/server/realtime/phases';

const T0 = 1_700_000_000_000;

test("the room's phone zone: the host's phone wins, else the latest phone's", () => {
	const zones = new Map([
		['host', 'America/Chicago'],
		['guest', 'Europe/London']
	]);
	expect(roomPhoneZone(zones, 'host', 'Europe/London')).toBe('America/Chicago');
	// No host, or a host whose phone never said: the latest phone.
	expect(roomPhoneZone(zones, undefined, 'Europe/London')).toBe('Europe/London');
	expect(roomPhoneZone(zones, 'quiet-host', 'Europe/London')).toBe('Europe/London');
	expect(roomPhoneZone(undefined, 'host', null)).toBeNull();
});

describe('the zone the clock reads (#2346)', () => {
	// 2026-12-04 04:00 UTC is 22:00 the evening before in Chicago (UTC-6 in winter).
	const chicagoTen = Date.UTC(2026, 11, 4, 4, 0);

	test('with TZ unset and a phone that reported America/Chicago, peak is due at 22:00 Chicago time', () => {
		const zone = phaseZone(undefined, 'America/Chicago');
		expect(zone).toBe('America/Chicago');
		expect(minutesIn(chicagoTen, zone)).toBe(22 * 60);
		expect(clockPhase(minutesIn(chicagoTen, zone))).toBe('peak');
		expect(clockPhase(minutesIn(chicagoTen - 60_000, zone))).toBe('warmup');
		// UTC would have called it four in the morning: late, the wrong phase.
		expect(clockPhase(minutesIn(chicagoTen, 'UTC'))).toBe('late');
	});

	test("with TZ set, the phone's zone is ignored: the core's own local time decides", () => {
		expect(phaseZone('Europe/Berlin', 'America/Chicago')).toBeUndefined();
		const d = new Date(chicagoTen);
		expect(minutesIn(chicagoTen, undefined)).toBe(d.getHours() * 60 + d.getMinutes());
	});

	test('with neither, the core keeps its own clock', () => {
		expect(phaseZone(undefined, null)).toBeUndefined();
		expect(phaseZone('', undefined)).toBeUndefined();
	});
});
const HOST: PersonRef = { singerId: 'host' };

function world(
	over: {
		minutes?: number;
		host?: PersonRef | null;
		phase?: StoredPhase['phase'];
		rollback?: (undo: () => void) => void;
	} = {}
) {
	const w = {
		now: T0,
		minutes: over.minutes ?? 23 * 60,
		song: null as null | { endsAt: number },
		host: over.host === undefined ? HOST : over.host,
		stored: { phase: over.phase ?? 'warmup', mode: 'auto', lastCall: false, since: 0 } as StoredPhase
	};
	const phases = createPhases({
		now: () => w.now,
		localMinutes: () => w.minutes,
		stage: () => (w.song ? { on: true, endsAt: w.song.endsAt } : { on: false, endsAt: w.now }),
		host: () => w.host,
		load: () => w.stored,
		save: (patch) => void (w.stored = { ...w.stored, ...patch }),
		rollback: over.rollback
	});
	return { w, phases };
}

describe('the clock', () => {
	test('peak from 22:00, late from 00:30, and the small hours are still the night', () => {
		expect(clockPhase(21 * 60 + 59)).toBe('warmup');
		expect(clockPhase(22 * 60)).toBe('peak');
		expect(clockPhase(29)).toBe('peak');
		expect(clockPhase(30)).toBe('late');
		expect(clockPhase(3 * 60)).toBe('late');
		expect(clockPhase(14 * 60)).toBe('warmup');
	});

	test('auto only moves forward: peak at 20:00 is left alone', () => {
		const { phases } = world({ minutes: 20 * 60, phase: 'peak' });
		expect(phases.tick()).toEqual({ changed: false });
	});
});

describe('the prompt', () => {
	test('a due phase asks the host, then switches after 1 min with no answer', () => {
		const { w, phases } = world();
		const step = phases.tick();
		expect(step.prompt).toEqual({
			to: 'peak',
			askedAt: new Date(T0).toISOString(),
			switchesAt: new Date(T0 + PROMPT_MS).toISOString(),
			askedOf: HOST
		});
		expect(phases.view().pending).toEqual(step.prompt!);
		w.now += PROMPT_MS - 1;
		expect(phases.tick().changed).toBe(false);
		w.now += 1;
		expect(phases.tick()).toEqual({ changed: true, switched: 'peak' });
		expect(w.stored).toMatchObject({ phase: 'peak', since: T0 + PROMPT_MS });
		expect(phases.view().pending).toBeNull();
	});

	test('with no host, whoever turned auto on is asked', () => {
		const { phases } = world({ host: null });
		phases.setMode('manual', { singerId: 'maya' });
		phases.setMode('auto', { singerId: 'maya' });
		expect(phases.tick().prompt?.askedOf).toEqual({ singerId: 'maya' });
	});

	test('AC3: with no host and nobody who turned phases on, it switches with no prompt', () => {
		const { w, phases } = world({ host: null });
		const step = phases.tick();
		expect(step).toEqual({ changed: true, switched: 'peak' });
		expect(step.prompt).toBeUndefined();
		expect(w.stored.phase).toBe('peak');
	});

	test('AC2: Not yet holds the prompt for 20 min', () => {
		const { w, phases } = world();
		phases.tick();
		expect(phases.answer('not-yet')).toEqual({ changed: true });
		expect(phases.view()).toMatchObject({ pending: null, heldUntil: T0 + HOLD_MS, phase: 'warmup' });
		w.now += HOLD_MS - 1;
		expect(phases.tick()).toEqual({ changed: false });
		expect(w.stored.phase).toBe('warmup');
		w.now += 1;
		expect(phases.tick().prompt?.to).toBe('peak');
	});

	test('#4856: the host turning auto off drops the prompt it was asked; the room stays put in manual', () => {
		const { w, phases } = world();
		phases.tick();
		expect(phases.setMode('manual', HOST)).toEqual({ changed: true });
		expect(phases.view().pending).toBeNull();
		w.now += PROMPT_MS;
		expect(phases.tick()).toEqual({ changed: false });
		expect(w.stored.phase).toBe('warmup');
	});

	test('#4856: a pick held for the song survives auto going back on and off', () => {
		const { w, phases } = world();
		w.song = { endsAt: T0 + 120_000 };
		phases.pick('late', HOST);
		phases.setMode('auto', HOST);
		phases.setMode('manual', HOST);
		expect(phases.view().pending?.to).toBe('late');
		w.now += 120_000;
		w.song = null;
		expect(phases.tick().switched).toBe('late');
	});

	test('#4929: Undo of the automatic switch (the old phase, then Auto held) is not asked again for 20 min', () => {
		const { w, phases } = world();
		phases.tick();
		w.now += PROMPT_MS;
		expect(phases.tick().switched).toBe('peak');
		phases.pick('warmup', HOST);
		expect(phases.setMode('auto', HOST, true)).toEqual({ changed: true });
		expect(phases.view()).toMatchObject({ phase: 'warmup', mode: 'auto', heldUntil: w.now + HOLD_MS });
		w.now += HOLD_MS - 1;
		expect(phases.tick()).toEqual({ changed: false });
		w.now += 1;
		expect(phases.tick().prompt?.to).toBe('peak');
	});

	test('#5086: a new host mid-minute is asked the same prompt, to the same time; the old host is no longer asked', () => {
		const { w, phases } = world();
		const first = phases.tick().prompt!;
		w.now += 20_000;
		w.host = { singerId: 'maya' };
		const step = phases.tick();
		expect(step).toEqual({ changed: true, prompt: { ...first, askedOf: { singerId: 'maya' } } });
		expect(phases.askedOf()).toEqual({ singerId: 'maya' });
		// Asked once: the next tick has nothing new to say.
		expect(phases.tick()).toEqual({ changed: false });
		w.now = Date.parse(first.switchesAt);
		expect(phases.tick().switched).toBe('peak');
	});

	test('#5360: a pick held for the song outlives a core restart and lands as the song ends, naming its picker', () => {
		const { w, phases } = world();
		w.song = { endsAt: T0 + 120_000 };
		phases.pick('late', { singerId: 'maya' });
		// Core restarts mid-song: a fresh phases reads the store.
		const again = createPhases({
			now: () => w.now,
			localMinutes: () => w.minutes,
			stage: () => (w.song ? { on: true, endsAt: w.song.endsAt } : { on: false, endsAt: w.now }),
			host: () => w.host,
			load: () => w.stored,
			save: (patch) => void (w.stored = { ...w.stored, ...patch })
		});
		expect(again.view().pending?.to).toBe('late');
		expect(again.heldBy()).toEqual({ singerId: 'maya' });
		w.song = null;
		expect(again.songEnded().switched).toBe('late');
		expect(w.stored.held).toBeNull();
		expect(again.heldBy()).toBeNull();
	});

	test("#5086: a pick held for the song stays its picker's when the host changes", () => {
		const { w, phases } = world();
		w.song = { endsAt: T0 + 120_000 };
		phases.pick('late', { singerId: 'maya' });
		w.host = { singerId: 'theo' };
		expect(phases.tick()).toEqual({ changed: false });
		expect(phases.askedOf()).toEqual({ singerId: 'maya' });
	});

	test("#5087: End now drops the clock's prompt; a held pick stays", () => {
		const { phases } = world();
		phases.tick();
		expect(phases.drop()).toEqual({ changed: true });
		expect(phases.view().pending).toBeNull();
		expect(phases.drop()).toEqual({ changed: false });
		const held = world();
		held.w.song = { endsAt: T0 + 120_000 };
		held.phases.pick('late', HOST);
		expect(held.phases.drop()).toEqual({ changed: false });
		expect(held.phases.view().pending?.to).toBe('late');
	});

	test('`switch` switches now when no song is on', () => {
		const { w, phases } = world();
		phases.tick();
		expect(phases.answer('switch')).toEqual({ changed: true, switched: 'peak' });
		expect(w.stored.phase).toBe('peak');
	});
});

describe('never mid-song (OPEN-P1)', () => {
	test('AC1: a due switch during a song happens after the song ends', () => {
		const { w, phases } = world({ host: null });
		w.song = { endsAt: T0 + 90_000 };
		expect(phases.tick()).toEqual({ changed: false });
		w.now += PROMPT_MS * 5;
		expect(phases.tick()).toEqual({ changed: false });
		expect(w.stored.phase).toBe('warmup');
		w.song = null;
		expect(phases.tick()).toEqual({ changed: true, switched: 'peak' });
	});

	test("a prompt's minute running out mid-song waits for the end too", () => {
		const { w, phases } = world();
		phases.tick();
		w.song = { endsAt: T0 + 200_000 };
		w.now += PROMPT_MS;
		expect(phases.tick().changed).toBe(false);
		expect(w.stored.phase).toBe('warmup');
		w.song = null;
		expect(phases.tick().switched).toBe('peak');
	});

	test('a pick during a song is held until it ends, and turns auto off at once', () => {
		const { w, phases } = world();
		w.song = { endsAt: T0 + 120_000 };
		expect(phases.pick('late', { singerId: 'maya' })).toEqual({ changed: true });
		expect(w.stored).toMatchObject({ phase: 'warmup', mode: 'manual' });
		expect(phases.view().pending).toEqual({
			to: 'late',
			askedAt: new Date(T0).toISOString(),
			switchesAt: new Date(T0 + 120_000).toISOString(),
			askedOf: { singerId: 'maya' }
		});
		w.now += 120_000;
		w.song = null;
		expect(phases.tick()).toEqual({ changed: true, switched: 'late' });
		expect(w.stored.mode).toBe('manual');
	});

	test('#5264: as the song ends, a held pick or a due switch applies at once, a running prompt keeps its minute', () => {
		const pick = world();
		pick.w.song = { endsAt: T0 + 120_000 };
		pick.phases.pick('peak', HOST);
		// The song is still the one on stage as it ends: the hand-off asks before the next turn starts.
		expect(pick.phases.songEnded()).toEqual({ changed: true, switched: 'peak' });
		expect(pick.phases.songEnded()).toEqual({ changed: false });
		const due = world({ host: null });
		due.w.song = { endsAt: T0 + 90_000 };
		due.phases.tick();
		expect(due.phases.songEnded()).toEqual({ changed: true, switched: 'peak' });
		const asked = world();
		asked.w.song = { endsAt: T0 + 200_000 };
		asked.phases.tick();
		expect(asked.phases.songEnded()).toEqual({ changed: false });
		asked.w.now += PROMPT_MS;
		expect(asked.phases.songEnded()).toEqual({ changed: true, switched: 'peak' });
	});

	test("#5725: a hand-off that throws keeps the pick held for the song, and a due switch, for the next song's end", () => {
		const state = new AuthoritativeState();
		const rollback = (undo: () => void) => state.onRollback(undo);
		/** `run` in a command that throws after it; the room record goes back with it, as the transaction does. */
		const thrown = (w: { stored: StoredPhase }, run: () => void) =>
			expect(() =>
				state.atomically(() => {
					const stored = w.stored;
					state.onRollback(() => void (w.stored = stored));
					run();
					throw new Error('part-way');
				})
			).toThrow('part-way');
		const pick = world({ rollback });
		pick.w.song = { endsAt: T0 + 120_000 };
		pick.phases.pick('peak', HOST);
		thrown(pick.w, () => expect(pick.phases.songEnded().switched).toBe('peak'));
		expect(pick.w.stored.phase).toBe('warmup');
		expect(pick.phases.view().pending?.to).toBe('peak');
		expect(pick.phases.songEnded()).toEqual({ changed: true, switched: 'peak' });
		// A switch due with nobody to ask is kept in memory only: it was lost for good.
		const due = world({ host: null, rollback });
		due.w.song = { endsAt: T0 + 90_000 };
		due.phases.tick();
		thrown(due.w, () => expect(due.phases.songEnded().switched).toBe('peak'));
		expect(due.phases.songEnded()).toEqual({ changed: true, switched: 'peak' });
		// A command that commits keeps what it did.
		const kept = world({ rollback });
		kept.w.song = { endsAt: T0 + 120_000 };
		kept.phases.pick('late', HOST);
		state.atomically(() => kept.phases.songEnded());
		expect(kept.phases.songEnded()).toEqual({ changed: false });
	});

	test('a pick with no song on switches now; manual mode never prompts', () => {
		const { w, phases } = world();
		expect(phases.pick('late', HOST)).toEqual({ changed: true, switched: 'late' });
		w.stored.phase = 'warmup';
		expect(phases.tick()).toEqual({ changed: false });
	});
});

test('Last call is a flag, and the wire state carries the hold and the pending prompt, never whom it asks', () => {
	const { phases } = world();
	expect(phases.setLastCall(true)).toEqual({ changed: true });
	expect(phases.setLastCall(true)).toEqual({ changed: false });
	phases.tick();
	const { to, askedAt, switchesAt, askedOf } = phases.view().pending!;
	expect(askedOf).toBeDefined();
	// DL-BLD-67: the asked person is their own MeView.phasePrompt's, not the endpoints' answer.
	expect(phaseState(phases.view())).toEqual({
		phase: 'warmup',
		mode: 'auto',
		lastCall: true,
		pending: { to, askedAt, switchesAt }
	});
});
