// C-24 §7: the LockView a locked control names, and the control a refused op was about.
import { describe, expect, test } from 'bun:test';
import { ROOM_CONTROLS, type RoomOp } from '$lib/contract';
import type { PersonView } from '$lib/party/types';
import { controlOfOp, lockViewOf } from '$lib/client/host/lock';
import { en } from '$lib/copy/en';
import { SEP } from '$lib/copy/sep';

const NOW = Date.parse('2026-12-04T22:40:00Z');
const alex = { id: 'p-alex', firstName: 'Alex' } as PersonView;
const people = (id: string) => (id === 's-alex' ? alex : null);

describe('lockViewOf', () => {
	test('no host, or a host not in the room yet: no lock to name', () => {
		expect(lockViewOf(null, people, NOW)).toBeNull();
		expect(lockViewOf({ by: { singerId: 's-gone' } }, people, NOW)).toBeNull();
	});
	test('the host, and a quiet phone’s whole minutes until the locks lift (at least 1)', () => {
		expect(lockViewOf({ by: { singerId: 's-alex' } }, people, NOW)).toEqual({ by: alex });
		const away = { since: '2026-12-04T22:30:00Z', opensAt: new Date(NOW + 4 * 60_000 + 1).toISOString() };
		expect(lockViewOf({ by: { singerId: 's-alex' }, away }, people, NOW)).toEqual({
			by: alex,
			away: { opensInMin: 5 }
		});
		const past = { since: '2026-12-04T22:30:00Z', opensAt: new Date(NOW - 1).toISOString() };
		expect(lockViewOf({ by: { singerId: 's-alex' }, away: past }, people, NOW)?.away).toEqual({ opensInMin: 1 });
	});
});

test('the page plate says what is locked under "{host} is the host", as written (C-24 shape F: "Turns locked")', () => {
	const l = en.host.locked;
	expect(l.plateBody('Turns')).toBe('Turns locked');
	expect(l.plateBody(en.host.control.settings.label)).toBe('Turns and TV look locked');
	// R5-135: a quiet host's countdown follows it on the same line.
	expect(l.plateBody('Turns') + l.plateQuiet(5)).toBe(`Turns locked${SEP}unlocks\u00a0in\u00a05\u00a0min`);
});

describe('controlOfOp', () => {
	test('each refusable op names the control it gates on the server', () => {
		const t = 't1';
		const cases: [RoomOp, string | null][] = [
			[{ op: 'play.skip', turnId: t }, 'skip'],
			[{ op: 'play.pause' }, 'playback'],
			[{ op: 'play.resume' }, 'playback'],
			[{ op: 'play.restart' }, 'playback'],
			[{ op: 'play.seek', turnId: t, toSec: 3 }, 'playback'],
			// #5852: the server's own rule, so a skipped break is a skip and the key and guide are `sound`.
			[{ op: 'play.seek', turnId: t, toSec: 9, fromGap: 0 }, 'skip'],
			// #5676: a break skip's Undo is a skip too.
			[{ op: 'play.seek', turnId: t, toSec: 3, fromGap: 2, undo: true }, 'skip'],
			[{ op: 'play.key', turnId: t, keyShift: -1 }, 'sound'],
			[{ op: 'play.guide', turnId: t, level: 0 }, 'sound'],
			[{ op: 'line.move', turnId: t, toIndex: 0 }, 'line'],
			[{ op: 'line.remove', turnId: t }, 'line'],
			[{ op: 'line.play-next', turnId: t }, 'line'],
			[{ op: 'line.add', turnId: t, songId: 's' }, null]
		];
		for (const [op, control] of cases) expect(`${op.op}:${controlOfOp(op)}`).toBe(`${op.op}:${control}`);
		for (const [op] of cases) {
			const c = controlOfOp(op);
			if (c) expect(ROOM_CONTROLS).toContain(c);
		}
	});
	test('removing the turn on stage ends the song, so it is the skip lock (hub.ts `ends`)', () => {
		expect(controlOfOp({ op: 'line.remove', turnId: 't-on' }, 't-on')).toBe('skip');
		expect(controlOfOp({ op: 'line.remove', turnId: 't-next' }, 't-on')).toBe('line');
	});
});
