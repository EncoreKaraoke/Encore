// #3855: a fixture room offers T-02 ideas as a live room does: its ready songs, none in the line or on stage.
import { expect, test } from 'bun:test';
import type { RoomSnapshot } from '$lib/contract/state';
import { fixtureIdeasOf } from '$lib/server/fixture-tv';

const song = (id: string, state = 'ready') => ({ id, state }) as RoomSnapshot['songs'][number];

test('ready songs nobody has, in the room order', () => {
	const room = {
		songs: [song('a'), song('b'), song('c', 'prep'), song('d'), song('e')],
		turns: [{ songId: 'b' }],
		now: { songId: 'd' }
	} as unknown as Pick<RoomSnapshot, 'songs' | 'turns' | 'now'>;
	expect(fixtureIdeasOf(room).map((s) => s.id)).toEqual(['a', 'e']);
	expect(fixtureIdeasOf({ ...room, now: null }).map((s) => s.id)).toEqual(['a', 'd', 'e']);
	// #4302: each says why it is there, as a live room's do.
	expect(fixtureIdeasOf(room).map((s) => s.why)).toEqual(['roomLoves', 'roomLoves']);
});
