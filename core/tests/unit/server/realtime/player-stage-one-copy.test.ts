// #2663: a production build loads player.ts twice (the SvelteKit routes bundle and server.ts's socket graph). An intro
// begun in one copy, by a route's skip, must be the intro the other copy's socket handlers read.
import { expect, test } from 'bun:test';
import { EMPTY_SONG_PROFILE, type Media, type QueueEntry } from '$lib/contract';
import type { HubDeps } from '$lib/server/realtime/hub';
import * as routes from '$lib/server/realtime/player';
import * as stage from '$lib/server/realtime/stage-room';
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

test('#2663: the intro one copy of player.ts begins is the one another copy reads', async () => {
	// A second module instance, as the other bundle has.
	// The stage's state lives in stage-room.ts (#5430), so that is the module the other bundle loads again.
	const sockets = (await import(`$lib/server/realtime/stage-room?copy=${Date.now()}`)) as typeof stage;
	expect(sockets).not.toBe(stage);

	const state = new AuthoritativeState();
	const entry: QueueEntry = {
		id: 'theo',
		mediaId: 'm1',
		singerId: 'theo',
		status: 'queued',
		rotationSeq: 0,
		addedAt: 1
	};
	state.hydrate([entry], null);
	const deps: HubDeps = {
		state,
		publish: () => {},
		mediaById: new Map([['m1', media]]),
		actorSingerId: 'theo',
		now: () => 1_000_000,
		showsStart: () => true,
		partyStarted: () => true,
		getSettings: () => ({ room: { autoStartSec: 5 } }) as ReturnType<NonNullable<HubDeps['getSettings']>>
	};

	routes.handlePlayerCommand({ cmd: 'play' }, deps);
	expect(state.playback.currentEntryId).toBe('theo');
	expect(stage.inIntro(deps, 'theo')).toBe(true);
	// Before #2663 the other copy had its own map, and read no intro at all.
	expect(sockets.inIntro(deps, 'theo')).toBe(true);
});
