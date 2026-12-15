// #5727: a command that throws takes the room's stage back with it, as it does the line and playback.
import { expect, test } from 'bun:test';
import { AuthoritativeState } from '$lib/server/state/store';
import { inIntro, roomOf } from '$lib/server/realtime/stage-room';

test('a command that throws takes back the stage it changed, nested fields too; a committed one keeps it', () => {
	const state = new AuthoritativeState();
	state.hydrate([{ id: 'a', singerId: 's', mediaId: 'm', status: 'playing', rotationSeq: 0, addedAt: 0 }], null);
	state.setPlayback({ currentEntryId: 'a', isPlaying: true, positionSec: 0 });
	roomOf(state).endWatch = { id: 'a', n: 1, pos: 0, runMs: 0, quietMs: 0 };
	expect(() =>
		state.atomically(() => {
			// The song starts its intro, and the TV's report moves the playhead, then the command's write fails.
			roomOf(state).introFor = { id: 'a', n: 2 };
			Object.assign(roomOf(state).endWatch!, { pos: 30, runMs: 5 });
			throw new Error('SQLITE_FULL');
		})
	).toThrow('SQLITE_FULL');
	expect(inIntro({ state }, 'a')).toBe(false);
	expect(roomOf(state)).toEqual({ endWatch: { id: 'a', n: 1, pos: 0, runMs: 0, quietMs: 0 } });
	state.atomically(() => void (roomOf(state).introFor = { id: 'a', n: 3 }));
	expect(inIntro({ state }, 'a')).toBe(true);
});
