// D-37: a song waits in its intro only while its singer's phone shows Start and the room's TV shows T-03.
import { expect, test } from 'bun:test';
import { showsStartIn, tvShowsIntroIn } from '$lib/server/ws/socket-data';

const phone = (singerId: string, showsStart = true) => ({ data: { role: 'phone' as const, singerId, showsStart } });
const tv = (showsStart = true) => ({ data: { role: 'tv' as const, singerId: undefined, showsStart } });

test("the singer's phone and a TV that shows T-03: the intro waits", () => {
	expect(showsStartIn([phone('theo'), tv()], ['theo'])).toBe(true);
	// A joined partner's phone counts too.
	expect(showsStartIn([phone('jo'), tv()], ['theo', 'jo'])).toBe(true);
});

test('an old /tv (no flag), no TV, or no phone of the singer: the song starts at once', () => {
	expect(showsStartIn([phone('theo'), tv(false)], ['theo'])).toBe(false);
	expect(showsStartIn([phone('theo')], ['theo'])).toBe(false);
	expect(showsStartIn([phone('jo'), tv()], ['theo'])).toBe(false);
	expect(showsStartIn([phone('theo', false), tv()], ['theo'])).toBe(false);
	expect(showsStartIn([tv()], ['theo'])).toBe(false);
});

test('#5161: the TV half alone: a TV that shows T-03, whatever the phones', () => {
	expect(tvShowsIntroIn([tv()])).toBe(true);
	expect(tvShowsIntroIn([phone('theo'), tv(false)])).toBe(false);
	expect(tvShowsIntroIn([phone('theo')])).toBe(false);
});
