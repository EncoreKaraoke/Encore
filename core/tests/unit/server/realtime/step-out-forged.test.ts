// D-37: step out and in act on the SENDER's turns. The hub overwrites whatever `singerId` an old-wire frame carries
// (hub.ts), which a hand mutation pass found nothing read (#5992).
import { expect, test } from 'bun:test';
import { EMPTY_SONG_PROFILE, type ClientCommand, type Media, type QueueEntry } from '$lib/contract';
import { handleQueueCommand, type HubDeps } from '$lib/server/realtime/hub';
import { AuthoritativeState } from '$lib/server/state/store';

const media: Media = {
	id: 'm1',
	source: 'youtube',
	sourceRef: 'x',
	title: 'm1',
	durationSec: 120,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: 'derived/stems/m1-instrumental.flac',
	songProfile: EMPTY_SONG_PROFILE
};

test("a forged singerId on step out or step in moves the sender's turns, never the named singer's", () => {
	const state = new AuthoritativeState();
	const turn = (id: string, singerId: string, i: number): QueueEntry => ({
		id,
		mediaId: 'm1',
		singerId,
		status: 'queued',
		rotationSeq: i,
		addedAt: i + 1
	});
	state.hydrate([turn('theo', 'theo', 0), turn('ana', 'ana', 1), turn('jo', 'jo', 2)], null);
	const mediaById = new Map([['m1', media]]);
	const as = (actorSingerId: string): HubDeps => ({ state, publish: () => {}, mediaById, actorSingerId });
	let n = 0;
	const send = (who: string, op: 'line.step-out' | 'line.step-in', singerId?: string) =>
		handleQueueCommand({ clientOpId: `op-${++n}`, op: { op, singerId } } as unknown as ClientCommand, as(who));
	const out = () => state.entries.filter((e) => e.outAt).map((e) => e.id);

	expect(send('theo', 'line.step-out', 'jo')).toBe(true);
	expect(out()).toEqual(['theo']);
	expect(send('jo', 'line.step-out')).toBe(true);
	expect(out()).toEqual(['theo', 'jo']);
	expect(send('jo', 'line.step-in', 'theo')).toBe(true);
	expect(out()).toEqual(['theo']);
});
