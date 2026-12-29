// ENC-NGW-004: the band's shape for each /turn screen, and the band's own copy.
import { expect, test } from 'bun:test';
import { bandShapeOf, stageHeadOf, turnHead, type BandFacts } from '$lib/client/wide/band-shape';
import { t } from '$lib/copy';

const f = (o: Partial<BandFacts>): BandFacts => ({
	screen: 'none',
	preparing: false,
	justSang: false,
	out: false,
	...o
});

test('AT-W-11: On deck lights the band; a song still being made is "Getting ready"', () => {
	expect(bandShapeOf(f({ screen: 'deck' }))).toBe('next');
	expect(bandShapeOf(f({ screen: 'deck', preparing: true }))).toBe('prep');
	// On deck comes before the last song's "Nice one".
	expect(bandShapeOf(f({ screen: 'deck', justSang: true }))).toBe('next');
});

test("AT-W-12, AT-W-13: You're up (and its partner-not-ready form), then Singing", () => {
	expect(bandShapeOf(f({ screen: 'up' }))).toBe('up');
	expect(bandShapeOf(f({ screen: 'partner' }))).toBe('up');
	expect(bandShapeOf(f({ screen: 'singing', justSang: true }))).toBe('singing');
});

test("AT-W-14: every G-25 plate is the band's Couldn't play", () => {
	for (const screen of ['failed', 'failed-off', 'cant'] as const) expect(bandShapeOf(f({ screen }))).toBe('failed');
});

test('After your song, out of the line, else at rest', () => {
	expect(bandShapeOf(f({ screen: 'waiting', justSang: true }))).toBe('after');
	expect(bandShapeOf(f({ screen: 'none', out: true }))).toBe('out');
	expect(bandShapeOf(f({ screen: 'none', justSang: true, out: true }))).toBe('after');
	expect(bandShapeOf(f({ screen: 'waiting' }))).toBe('rest');
	expect(bandShapeOf(f({}))).toBe('rest');
});

test('the turn shapes have a head; rest, Singing and Out keep the song', () => {
	expect(['next', 'prep', 'up', 'failed', 'after'].every((s) => turnHead(s as never))).toBe(true);
	expect(['rest', 'singing', 'out'].some((s) => turnHead(s as never))).toBe(false);
});

test('AT-W-12, AT-W-15: the Line heads with your song only while it is on stage', () => {
	expect(stageHeadOf('up')).toBe('up');
	expect(stageHeadOf('partner')).toBe('up');
	expect(stageHeadOf('singing')).toBe('singing');
	expect(stageHeadOf('failed')).toBe('failed');
	for (const screen of ['failed-off', 'cant', 'deck', 'waiting', 'none'] as const)
		expect(stageHeadOf(screen)).toBeNull();
});

test("the band's words (wide.md): On deck, getting ready, Skip's ask, cheers", () => {
	const w = t.wide.turn;
	// The copy's dots carry a no-break space before them (#3732).
	const plain = (s: string) => s.replace(/\s·\s/g, ' · ');
	expect(plain(w.next('Purple Rain', 'Zombie', 2))).toBe('Purple Rain · after Zombie · ~2 min');
	expect(w.next('Purple Rain', '', null)).toBe('Purple Rain');
	expect(plain(w.prep('Purple Rain', 'Zombie'))).toBe('Getting Purple Rain ready · after Zombie');
	expect(w.endAsk('Purple Rain')).toBe('End Purple Rain?');
	expect(plain(w.cheers('Purple Rain', 16))).toBe('Purple Rain · 16 cheers');
	expect(plain(w.cheers('Purple Rain', 1))).toBe('Purple Rain · 1 cheer');
	expect(w.cheers('Purple Rain', 0)).toBe('Purple Rain');
	expect(plain(w.keptSpot('Purple Rain'))).toBe('Purple Rain · you keep your spot');
});
