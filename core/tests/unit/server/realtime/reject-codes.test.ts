// #3956: every hub refusal carries its D-01 code from where it is made. Each row pins one refusal's code, so a reworded
// reason cannot change it; the guard below fails if a refusal function goes back to returning a bare string.
import { test, expect } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateCommand, type HubDeps } from '$lib/server/realtime/hub';
import { AuthoritativeState } from '$lib/server/state/store';
import type { ErrorCode } from '$lib/contract/errors';
import { EMPTY_SONG_PROFILE, MAX_RETRIES, type Media, type QueueEntry, type QueueOp } from '$lib/contract';

const media = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'x',
	title: id,
	durationSec: 100,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	songProfile: EMPTY_SONG_PROFILE
});

const entry = (id: string, singerId: string, seq: number, over: Partial<QueueEntry> = {}): QueueEntry => ({
	id,
	mediaId: 'm1',
	singerId,
	status: 'queued',
	rotationSeq: seq,
	addedAt: seq,
	...over
});

const ENTRIES = [
	entry('stage', 'maya', 0, { status: 'playing' }),
	entry('mine', 'theo', 1),
	entry('hers', 'maya', 2),
	entry('dead', 'theo', 3, { status: 'picking', retries: MAX_RETRIES }),
	entry('used', 'theo', 4, { deferred: true }),
	entry('duo', 'theo', 5, { duet: { state: 'joined' }, partnerId: 'maya' }),
	entry('gone', 'theo', 6, { status: 'done' })
];

function deps(over: Partial<HubDeps> = {}): HubDeps {
	const state = new AuthoritativeState();
	state.hydrate(
		ENTRIES.map((e) => ({ ...e })),
		null
	);
	state.setPlayback({ currentEntryId: 'stage' });
	return {
		state,
		publish: () => {},
		mediaById: new Map([
			['m1', media('m1')],
			['m2', media('m2')]
		]),
		listSingers: () => [],
		actorSingerId: 'theo',
		...over
	};
}

const locked: Partial<HubDeps> = {
	roomGate: () => ({ ok: false, code: 'locked', host: {} as never })
};

const singerSkips: Partial<HubDeps> = { getSettings: () => ({ room: { whoCanSkip: 'singer' } }) as never };

const ROWS: [string, QueueOp | null, ErrorCode, Partial<HubDeps>?][] = [
	['not joined', { op: 'line.remove', id: 'mine' }, 'not_joined', { actorSingerId: undefined }],
	['unknown entry', { op: 'turn.retry', id: 'ghost' }, 'stale'],
	['not waiting', { op: 'turn.for-room', id: 'gone', on: true }, 'stale'],
	['someone else’s entry', { op: 'turn.surprise', id: 'hers', on: true }, 'not_yours'],
	['bad on', { op: 'turn.for-room', id: 'mine', on: 'yes' as never }, 'bad_request'],
	['bad keyShift', { op: 'turn.prefs', id: 'mine', keyShift: 99, guideLevel: null }, 'bad_request'],
	['retry not held', { op: 'turn.retry', id: 'mine' }, 'stale'],
	['failed twice', { op: 'turn.retry', id: 'dead' }, 'bad_request'],
	['not yet spent', { op: 'line.let-others-first', id: 'used', toIdx: 4 }, 'bad_request'],
	['nobody behind', { op: 'line.let-others-first', id: 'mine', toIdx: -1 }, 'stale'],
	['non-integer toIdx', { op: 'line.let-others-first', id: 'mine', toIdx: 1.5 }, 'bad_request'],
	['own song let through', { op: 'line.let-others-first', id: 'mine', toIdx: 2 }, 'bad_request'],
	['locked', { op: 'line.remove', id: 'hers' }, 'locked', locked],
	['only the singer skips', { op: 'line.remove', id: 'stage' }, 'not_yours', singerSkips],
	['move a playing song', { op: 'line.move', id: 'stage', toIdx: 0 }, 'stale'],
	['swap a playing song', { op: 'line.swap', id: 'stage', mediaId: 'm2', keyShift: 0 }, 'stale'],
	['failed turn has no grip', { op: 'line.move-mine', id: 'dead', toSeq: 0 }, 'bad_request'],
	['duet ask over', { op: 'duet.open', id: 'duo' }, 'stale'],
	['invite yourself', { op: 'duet.invite', id: 'mine', to: 'theo', expiresAt: '' }, 'bad_request'],
	['decline not invited', { op: 'duet.decline', id: 'mine' }, 'stale'],
	['ready not boolean', { op: 'turn.ready', id: 'mine', ready: 1 as never }, 'bad_request'],
	['step in with nothing out', { op: 'line.step-in', singerId: 'theo' }, 'stale'],
	['server-owned status', { op: 'status', id: 'mine', status: 'done' }, 'bad_request'],
	['malformed', null, 'bad_request']
];

for (const [name, op, code, over] of ROWS)
	test(`${name}: ${code}`, () => {
		const cmd = op ? { clientOpId: 'c', op } : ({ clientOpId: 'c' } as never);
		expect(validateCommand(cmd, deps(over))?.code).toBe(code);
	});

test('step out with a song on stage is forbidden, and says why', () => {
	const r = validateCommand(
		{ clientOpId: 'c', op: { op: 'line.step-out', singerId: '', at: 0 } },
		deps({ actorSingerId: 'maya' })
	);
	expect(r).toMatchObject({ code: 'forbidden', detail: { reason: 'on-stage' } });
});

test('a banned song carries its shame', () => {
	const r = validateCommand(
		{ clientOpId: 'c', op: { op: 'line.add', entry: entry('new', 'theo', 9) } },
		deps({ bannedShame: () => 'custom' })
	);
	expect(r).toMatchObject({ code: 'song_banned', detail: { shame: 'custom' } });
});

test('no refusal function returns a bare string, and nothing reads a code back off a reason', () => {
	const dir = join(import.meta.dir, '../../../../src/lib/server/realtime');
	for (const f of readdirSync(dir).filter((n) => n.endsWith('.ts'))) {
		const src = readFileSync(join(dir, f), 'utf8');
		expect(src, f).not.toMatch(/Refusal\([^)]*\)\s*:\s*string\s*\|\s*null/);
		expect(src, f).not.toContain('rejectCodeOf');
	}
});
