// #3820: D-34's one-name-per-room check (assertNameFree, for POST /api/join and PATCH /api/me) is blind to a decomposed
// accent and a zero-width mark, and a name with nothing visible is refused, so no guest takes a name that renders
// exactly like one already here, or a blank one.
import { test, expect } from 'bun:test';
import { assertNameFree, NameTakenError } from '$lib/server/singers/join';
import { guestName, parseJoinRequest } from '$lib/contract/join';
import type { SingersDeps } from '$lib/server/singers/deps';

const ROOM = 'r1';

/** A room where `names` are all connected right now. */
function roomWith(names: string[]): SingersDeps {
	const singers = names.map((displayName, i) => ({ id: `s${i}`, displayName, slot: 1 }));
	return {
		now: () => 0,
		settings: { getRoom: () => ({ presenceGraceMinutes: 5 }) },
		presence: { online: () => singers.map((s) => s.id), stateOf: () => 'here' },
		nights: { closedAt: () => null },
		singers: { listPublic: () => singers },
		state: { entries: [] }
	} as unknown as SingersDeps;
}

const taken = (app: SingersDeps, name: string) => {
	try {
		assertNameFree(app, ROOM, name);
		return false;
	} catch (e) {
		if (e instanceof NameTakenError) return true;
		throw e;
	}
};

test('CONTROL: the same name in another case is taken', () => {
	expect(taken(roomWith(['Alex']), 'ALEX')).toBe(true);
});

test('the same name in another Unicode normal form (NFD) is taken', () => {
	const nfc = 'Jos\u00e9';
	const nfd = 'Jose\u0301';
	expect(nfd).not.toBe(nfc);
	expect(taken(roomWith([nfc]), nfd)).toBe(true);
});

test('the same name with an invisible zero-width character is taken', () => {
	expect(taken(roomWith(['Alex']), 'Alex\u200b')).toBe(true);
});

test('a join name made only of invisible characters is refused', () => {
	const body = { code: 'ABCDEF', opId: 'op1', name: '\u200b\u200b', slot: 1 };
	// Compare against a valid control so the code length is right for this build.
	const control = parseJoinRequest({ ...body, name: 'Ann' });
	expect(control).not.toBeNull();
	expect(parseJoinRequest(body)).toBeNull();
	expect(parseJoinRequest({ ...body, name: '\u200d\u200d' })).toBeNull();
});

test('a name is stored NFC with its invisible marks gone, and an emoji sequence keeps its joiner', () => {
	expect(guestName(' Jose\u0301\u200b ')).toBe('José');
	const family = '\u{1F469}\u200d\u{1F467}';
	expect(guestName(family)).toBe(family);
	const body = { code: 'ABCDEF', opId: 'op1', name: 'Alex\u200b', slot: 1 };
	expect(parseJoinRequest(body)?.name).toBe('Alex');
});

/** The #3937 review's cases: each renders as "Alex" and none is `\p{Cf}`. me-patch.test.ts runs them on rename. */
const ALEX_LOOKALIKES: Record<string, string> = {
	'variation selector 16': 'Alex\u{fe0f}',
	'combining grapheme joiner': 'Al\u{34f}ex',
	'Hangul filler': 'Alex\u{3164}',
	'braille blank': 'Alex\u{2800}',
	fullwidth: '\u{ff21}lex',
	'math bold': '\u{1d400}lex'
};

test('#3937 review: a default-ignorable, a filler, a braille blank or a compatibility form still makes "Alex" taken', () => {
	for (const [what, name] of Object.entries(ALEX_LOOKALIKES)) expect(taken(roomWith(['Alex']), name), what).toBe(true);
	expect(taken(roomWith(['Alex']), 'Alexa')).toBe(false);
});

test('#3937 review: a join name of only fillers or braille blanks is refused; C1 controls are not stored', () => {
	const body = { code: 'ABCDEF', opId: 'op1', name: 'Ann', slot: 1 };
	expect(parseJoinRequest(body)).not.toBeNull();
	for (const name of ['\u{3164}', '\u{3164}\u{3164}', '\u{2800}', '\u{fe0f}\u{34f}'])
		expect(parseJoinRequest({ ...body, name }), JSON.stringify(name)).toBeNull();
	expect(parseJoinRequest({ ...body, name: 'Al\u0085e\u009bx' })?.name).toBe('Alex');
	expect(guestName('\u0080Ann\u009f')).toBe('Ann');
});
