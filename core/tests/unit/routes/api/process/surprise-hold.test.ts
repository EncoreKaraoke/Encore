// #3818: POST /api/process { surprise: true } holds a song only once it is known and still to make, and never over
// another singer's live hold. A hold hides the song from every other viewer's /api/library (maskLibrary) for
// SURPRISE_HOLD_MS, so a ready song, a made-up id or someone else's surprise must not get one.
import { test, expect, afterEach, beforeEach } from 'bun:test';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { POST } from '$routes/api/process/+server';
import { AuthoritativeState } from '$lib/server/state/store';
import { JobRepository } from '$lib/server/jobs/repository';
import { migratedDb } from '$lib/server/db/test-db';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { LocalMediaStore } from '$lib/server/media/store';
import { SurpriseHolds, maskLibrary } from '$lib/server/realtime/surprise';
import type { Media } from '$lib/contract';

const APP_KEY = Symbol.for('encore.app');
const NOW = 1_700_000_000_000;
let root: string;
let saved: string | undefined;

beforeEach(() => {
	saved = process.env.MEDIA_DIR;
	root = mkdtempSync(join(tmpdir(), 'encore-bughunt-'));
	process.env.MEDIA_DIR = root;
	mkdirSync(join(root, 'derived', 'stems'), { recursive: true });
	writeFileSync(join(root, 'derived/stems/m1-instrumental.flac'), Buffer.alloc(10, 1));
});
afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
	if (saved === undefined) delete process.env.MEDIA_DIR;
	else process.env.MEDIA_DIR = saved;
	rmSync(root, { recursive: true, force: true });
});

function installApp(singerId: string, holds = new SurpriseHolds()) {
	const db = migratedDb();
	const m: Media = {
		id: 'm1',
		source: 'local',
		sourceRef: 'library/m1.flac',
		title: 'Everyone knows this one',
		durationSec: 200,
		stemStatus: 'ready',
		instrumentalRef: 'derived/stems/m1-instrumental.flac'
	};
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = {
		now: () => NOW,
		mediaById: new Map([
			['m1', m],
			['m2', { ...m, id: 'm2', sourceRef: 'library/m2.flac', stemStatus: 'none', instrumentalRef: undefined }]
		]),
		state: new AuthoritativeState(),
		jobs: new JobRepository(db),
		singers: { bySessionToken: () => ({ id: singerId, displayName: singerId }) },
		settings: new SettingsRepository(db),
		media: { upsert: () => {} },
		mediaStore: new LocalMediaStore(),
		publish: () => {},
		surpriseHolds: holds,
		workerHub: { dispatch: () => {}, isUnservable: () => false }
	};
	return { m, holds };
}

const call = (mediaId: string) =>
	POST({
		request: new Request('http://x/api/process', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ mediaId, surprise: true })
		}),
		cookies: { get: () => 'tok' }
	} as never);

test('a ready song asked for with surprise:true is answered alreadyReady and is NOT hidden from the room', async () => {
	const { m, holds } = installApp('mallory');
	const body = (await (await call('m1')).json()) as { alreadyReady?: boolean };
	expect(body.alreadyReady).toBe(true);
	// Nothing is being made, so there is no progress to keep secret: no hold.
	expect([...holds.live(NOW)]).toEqual([]);
	// What another guest's /api/library would list.
	const seen = maskLibrary([m], [], [], [], 'bob', new Map([['m1', m]]), holds.live(NOW));
	expect(seen.library.map((x) => x.id)).toEqual(['m1']);
});

test('a song id that is not in the catalog places no hold', async () => {
	const { holds } = installApp('mallory');
	await call('no-such-song');
	expect([...holds.live(NOW)]).toEqual([]);
});

test('a song still to make is held for the caller as it starts', async () => {
	const { holds } = installApp('mallory');
	const body = (await (await call('m2')).json()) as { job?: { id: string } };
	expect(body.job?.id).toBeTruthy();
	expect([...holds.live(NOW)]).toEqual([['m2', 'mallory']]);
});

test('a make whose start throws leaves no hold behind (#3937 review)', async () => {
	const { holds } = installApp('mallory');
	const app = (globalThis as unknown as Record<PropertyKey, { workerHub: { dispatch: () => void } }>)[APP_KEY]!;
	app.workerHub.dispatch = () => {
		throw new Error('hub down');
	};
	await expect(call('m2')).rejects.toThrow('hub down');
	expect([...holds.live(NOW)]).toEqual([]);
});

test("another singer's surprise hold is not moved to the caller", async () => {
	const holds = new SurpriseHolds();
	holds.hold('m2', 'alice', NOW);
	installApp('mallory', holds);
	await call('m2');
	expect(holds.live(NOW).get('m2')).toBe('alice');
});
