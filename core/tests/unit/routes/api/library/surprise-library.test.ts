// "Surprise song" (#1463), through the real `/api/library` and `/api/search` handlers: a guest's cookie gets no trace
// of a hidden song (not in the catalog, in flight only under its stub, not among the just-added songs), and its
// singer's cookie gets their own song as it is.
import { test, expect, afterEach } from 'bun:test';
import { GET as library } from '$routes/api/library/+server';
import { GET as search } from '$routes/api/search/+server';
import { JobRepository } from '$lib/server/jobs/repository';
import { MediaRepository } from '$lib/server/media/repository';
import { migratedDb } from '$lib/server/db/test-db';
import { AuthoritativeState } from '$lib/server/state/store';
import { SESSION_COOKIE } from '$lib/server/singers/repository';
import { surpriseStubId, type Media, type QueueEntry } from '$lib/contract';
import { routeEvent } from '../../../server/http/route-event';

const APP_KEY = Symbol.for('encore.app');
afterEach(() => {
	delete (globalThis as Record<PropertyKey, unknown>)[APP_KEY];
});

const song = (id: string, title: string, stemStatus: Media['stemStatus']): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'vid-' + id,
	title,
	durationSec: 200,
	stemStatus,
	instrumentalRef: stemStatus === 'ready' ? `derived/stems/${id}.flac` : undefined,
	lyricsStatus: 'ready'
});
const turn = (id: string, singerId: string, mediaId: string, surprise = false): QueueEntry => ({
	id,
	mediaId,
	singerId,
	status: 'queued',
	rotationSeq: 0,
	addedAt: 1,
	surprise
});

function seed(secret: Media) {
	const db = migratedDb();
	const media = new MediaRepository(db);
	const open = song('m-open', 'Open Song', 'ready');
	media.upsert(open);
	media.upsert(secret);
	const jobs = new JobRepository(db);
	if (secret.stemStatus !== 'ready') jobs.enqueue(secret.id, 'stems', 0, 1_700_000_000_000);
	const state = new AuthoritativeState();
	state.hydrate([turn('t1', 'theo', secret.id, true), turn('m1', 'maya', 'm-open')], null);
	const recent = [secret.id, 'm-open'];
	(globalThis as Record<PropertyKey, unknown>)[APP_KEY] = {
		mediaById: new Map([
			['m-open', open],
			[secret.id, secret]
		]),
		media,
		jobs,
		state,
		// `theo@before` is Theo's session from an earlier room (#4663).
		singers: {
			bySessionToken: (t?: string) => {
				const [id, before] = (t ?? '').split('@');
				return id ? { id, roomId: before ? 'room-before' : 'room-now' } : undefined;
			}
		},
		activeRoomId: 'room-now',
		nights: { closedAt: () => null },
		workerHub: { isUnservable: () => false, noMakerMedia: () => [] },
		pendingDeletes: { has: () => false },
		popularity: { recent: () => recent, popular: () => recent },
		now: () => 1_700_000_000_000
	};
}

async function get(handler: typeof library, path: string, who: string | undefined) {
	const url = new URL('http://x' + path);
	const res = await handler(
		routeEvent({
			url,
			request: new Request(url),
			cookies: { get: (name: string) => (name === SESSION_COOKIE ? who : undefined) }
		}) as never
	);
	return (await res.json()) as Record<string, unknown>;
}

test('a guest: a ready surprise is not in the catalog, and nothing in the reply names it', async () => {
	seed(song('m-secret', 'Bohemian Rhapsody', 'ready'));
	const body = await get(library, '/api/library', 'maya');
	expect((body.library as Media[]).map((m) => m.id)).toEqual(['m-open']);
	expect(JSON.stringify(body)).not.toContain('Bohemian');
	expect(JSON.stringify(body)).not.toContain('m-secret');
});

test('a guest: a surprise being made is listed under its turn’s stub, so the row still says "making"', async () => {
	seed(song('m-secret', 'Bohemian Rhapsody', 'queued'));
	const body = await get(library, '/api/library', 'maya');
	expect((body.processing as { media: Media }[]).map((p) => p.media.id)).toEqual([surpriseStubId('t1')]);
	expect(JSON.stringify(body)).not.toContain('Bohemian');
});

test('its singer gets their own song as it is', async () => {
	seed(song('m-secret', 'Bohemian Rhapsody', 'ready'));
	const body = await get(library, '/api/library', 'theo');
	expect((body.library as Media[]).map((m) => m.id).sort()).toEqual(['m-open', 'm-secret']);
});

test('#4663: a session from another room is no viewer, so even its singer id is shown no surprise', async () => {
	seed(song('m-secret', 'Bohemian Rhapsody', 'ready'));
	const body = await get(library, '/api/library', 'theo@before');
	expect((body.library as Media[]).map((m) => m.id)).toEqual(['m-open']);
	expect(JSON.stringify(body)).not.toContain('Bohemian');
});

test('/api/search with no words: a surprise is not among the just-added or popular songs', async () => {
	seed(song('m-secret', 'Bohemian Rhapsody', 'ready'));
	const body = await get(search, '/api/search', 'maya');
	expect(JSON.stringify(body)).not.toContain('Bohemian');
	expect((body.recent as Media[]).map((m) => m.id)).toEqual(['m-open']);
});

test('#4534 /api/search with words: a guest never sees another singer’s surprise; its singer does', async () => {
	seed(song('m-secret', 'Bohemian Rhapsody', 'ready'));
	const guest = await get(search, '/api/search?q=bohemian', 'maya');
	expect(JSON.stringify(guest)).not.toContain('Bohemian');
	expect(JSON.stringify(guest)).not.toContain('m-secret');
	const own = await get(search, '/api/search?q=bohemian', 'theo');
	expect((own.ready as Media[]).map((m) => m.id)).toEqual(['m-secret']);
});

test('#4534 /api/search with words takes D-36’s bucket: past 20 in 10 s a singer gets 429 rate_limited', async () => {
	seed(song('m-secret', 'Bohemian Rhapsody', 'ready'));
	const url = new URL('http://x/api/search?q=open');
	const ask = (who: string) =>
		search(
			routeEvent({
				url,
				request: new Request(url),
				cookies: { get: (name: string) => (name === SESSION_COOKIE ? who : undefined) }
			}) as never
		) as Promise<Response>;
	for (let i = 0; i < 20; i++) expect((await ask('maya')).status).toBe(200);
	const refused = await ask('maya');
	expect([refused.status, refused.headers.get('retry-after')]).toEqual([429, '1']);
	expect(await refused.json()).toMatchObject({ ok: false, code: 'rate_limited' });
	// Per singer: another guest is not held back.
	expect((await ask('theo')).status).toBe(200);
});
