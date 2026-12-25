// #6103: the matcher's names for one song across catalogues. Each positive is a miss from the lists 1-7 run on
// #6103 (the track as the list has it, YouTube Music's top hit as it came back); each negative must still refuse.
import { test, expect } from 'bun:test';
import { billedArtists, romanizeHangul, sameBilling, takesOf, titleKeys } from '$lib/server/lists/aliases';
import { hitMatches } from '$lib/server/lists/matcher';
import type { SearchResult } from '$lib/server/media/resolver';
import { songKey } from '$lib/server/media/same-song';

const hit = (artist: string, title: string, durationSec: number): SearchResult => ({
	source: 'youtube',
	sourceRef: 'v',
	title,
	artist,
	durationSec
});
const track = (artist: string, title: string, durationSec?: number) => ({
	artist,
	title,
	...(durationSec ? { durationSec } : {}),
	sourceUrl: 'https://example.test'
});

test('Hangul reads in Revised Romanization, everything else as it is', () => {
	expect(romanizeHangul('해금')).toBe('haegeum');
	expect(romanizeHangul('정국 (Jung Kook)')).toBe('jeongguk (Jung Kook)');
	expect(romanizeHangul('Love 꽃')).toBe('Love kkot');
});

test('a title keeps its spellings: release tail dropped, both sides of a bilingual title, Hangul romanized', () => {
	expect(titleKeys('Seven - Explicit Ver. (feat. Latto)')).toContain('seven');
	expect(titleKeys('Last Christmas - 2006 Remaster')).toContain('lastchristmas');
	expect(titleKeys('万事快調 - Tout va bien')).toContain('toutvabien');
	expect(titleKeys('해금')).toContain('haegeum');
	// A remix, a live take, an edit or a language version is another recording: its tail stays.
	for (const t of ['Seven - Remix', 'Seven - Live', 'Seven - Radio Edit', 'Seven - Japanese Ver.'])
		expect(titleKeys(t)).not.toContain('seven');
	// Two Latin halves are one title, not two names.
	expect(titleKeys('Mary’s Boy Child - Oh My Lord')).not.toContain('ohmylord');
});

test('a credit bills its artists first-billed first, each with its bracket alias', () => {
	expect(billedArtists('V with Park Hyo Shin')).toEqual([['v'], ['parkhyoshin']]);
	expect(billedArtists('정국 (Jung Kook)')[0]).toEqual(['정국', 'jeongguk', 'jungkook']);
	expect(billedArtists('RM & 조유진').map((n) => n.at(-1))).toEqual(['rm', 'joyujin']);
	// "and" and "x" are inside band names.
	expect(billedArtists('Florence and the Machine')).toHaveLength(1);
	expect(billedArtists('Lil Nas X')).toHaveLength(1);
	// An unspaced "/" or "&" is inside a name.
	for (const band of ['AC/DC', 'Simon&Garfunkel']) expect(billedArtists(band), band).toHaveLength(1);
	expect(billedArtists('Earth, Wind & Fire feat. The Emotions')).toHaveLength(4);
	// A comma before "The" may be inside the name: the first is spelled whole too, and the split stays.
	expect(billedArtists('Tyler, The Creator')[0]).toEqual(['tyler', 'tylerthecreator']);
	expect(sameBilling('Tyler, The Creator', 'Tyler the Creator')).toBe(true);
	expect(sameBilling('Kendrick Lamar, The Weeknd', 'Kendrick Lamar')).toBe(true);
	expect(sameBilling('Kendrick Lamar, The Weeknd', 'The Weeknd & Daft Punk')).toBe(false);
});

test('the misses from lists 1-7 now match', () => {
	const cases: [ReturnType<typeof track>, SearchResult][] = [
		[track('Agust D', '해금'), hit('Agust D', 'Haegeum', 169)],
		[track('Pizzicato Five', 'Tout va bien', 274), hit('Pizzicato Five', '万事快調 - Tout va bien', 275)],
		[track('Pizzicato Five', 'All About Me', 113), hit('Pizzicato Five', '私のすべて - All About Me', 114)],
		[track('Jung Kook', 'Seven (feat. Latto)', 184), hit('Jung Kook', 'Seven - Explicit Ver. (feat. Latto)', 185)],
		[track('Jung Kook feat. Latto', 'Seven'), hit('Jung Kook', 'Seven - Explicit Ver. (feat. Latto)', 185)],
		[track('Jung Kook', 'Standing Next to You'), hit('정국 (Jung Kook)', 'Standing Next to You', 207)],
		[track('V with Park Hyo Shin', 'Winter Ahead'), hit('V & Park Hyo Shin', 'Winter Ahead', 235)],
		[track('RM, Youjeen', 'Wild Flower (with youjeen)'), hit('RM & 조유진', 'Wild Flower', 274)],
		[
			track('The Andrews Sisters', 'Mele Kalikimaka (Merry Christmas)', 176),
			hit('Bing Crosby & The Andrews Sisters', 'Mele Kalikimaka (Merry Christmas)', 176)
		],
		[track('Sidhu Moose Wala', 'Devil', 245), hit('Sidhu Moosewala', 'Devil', 246)]
	];
	for (const [t, h] of cases) expect(hitMatches(h, t), `${t.artist} - ${t.title}`).toBe(true);
});

test('a take named on both sides is one take; a bracket that names no take is the title', () => {
	expect(takesOf('Seven (Live at the Hall) - Remix')).toBe('live,remix');
	expect(takesOf('Seven (feat. Latto)')).toBe('');
	expect(takesOf('Live Forever')).toBe('');
	expect(hitMatches(hit('Jung Kook', 'Seven (Live)', 185), track('Jung Kook', 'Seven (Live)', 184))).toBe(true);
	expect(hitMatches(hit('Jung Kook', 'Seven (Vocal)', 185), track('Jung Kook', 'Seven', 184))).toBe(true);
	// Whole words only: these name no take.
	for (const t of ['Seven (Lively Mix)', 'Seven (Liverpool)', 'Seven (Livestream)', 'Seven (Remixes)'])
		expect(takesOf(t), t).toBe('');
	// A language version's short form is the same take as its long one.
	expect(takesOf('Seven (Eng. Ver.)')).toBe(takesOf('Seven (English Version)'));
	expect(takesOf('Seven (Kor. Ver.)')).toBe('ver:ko');
	expect(takesOf('Seven (Jpn Ver.)')).toBe('ver:ja');
	// A word edge is any Latin letter's: "ñeng" is not "eng", and "Liveñ" is not "Live", but "Live版" is live.
	expect(takesOf('Seven (ñeng Ver.)')).toBe('');
	expect(takesOf('Seven (Liveñ)')).toBe('');
	expect(takesOf('七里香 (Live版)')).toBe('live');
	expect(takesOf('Seven (Live, 2019)')).toBe('live');
	expect(hitMatches(hit('Jung Kook', 'Seven (Eng. Ver.)', 185), track('Jung Kook', 'Seven', 184))).toBe(false);
});

test('the artist prefix folds accents and still stops at a real space', () => {
	expect(hitMatches(hit('Beyonce Knowles', 'Halo', 261), track('Beyoncé', 'Halo', 261))).toBe(true);
	expect(hitMatches(hit('AC', 'Thunderstruck', 292), track('AC/DC', 'Thunderstruck', 292))).toBe(false);
	// Only Latin accents fold: a voiced kana is another letter, in the prefix and in songKey.
	expect(hitMatches(hit('カクト Band', 'Ai', 200), track('ガクト', 'Ai', 200))).toBe(false);
	expect(hitMatches(hit('カクト', 'Ai', 200), track('ガクト', 'Ai', 200))).toBe(false);
	expect(songKey('ガクト')).not.toBe(songKey('カクト'));
	expect(songKey('Beyoncé')).toBe('beyonce');
});

test('full-width and lenticular brackets name takes too', () => {
	expect(takesOf('七里香（Live）')).toBe('live');
	expect(takesOf('七里香【Live】')).toBe('live');
	expect(hitMatches(hit('周杰倫', '七里香（Live）', 300), track('周杰倫', '七里香', 299))).toBe(false);
});

test('a mark stays with its letter: Thai and Indic vowel signs are no space, and only Latin and Greek letters fold', () => {
	expect(songKey('Ελλάδα')).toBe(songKey('ΕΛΛΑΔΑ'));
	expect(songKey('Σ’αγαπώ')).toBe(songKey('Σ’ αγαπω'));
	expect(songKey('สวัสดี')).toBe('สวัสดี');
	expect(songKey('नमस्ते दुनिया')).toBe('नमस्ते दुनिया');
	expect(songKey('Мой')).not.toBe(songKey('Мои'));
	expect(songKey('Café Tacvba')).toBe('cafe tacvba');
	// A mark on no letter goes: an emoji's variation selector is no part of the title.
	expect(songKey('Song \u2764\uFE0F')).toBe(songKey('Song'));
	expect(takesOf('七里香「Live」')).toBe('live');
});

test('still refused: another artist, another take, another length, another script with no shared spelling', () => {
	const cases: [ReturnType<typeof track>, SearchResult][] = [
		// Another artist, even billed beside the first-billed one elsewhere.
		[track('Bing Crosby', 'Christmas Island', 155), hit('The Andrews Sisters', 'Christmas Island', 155)],
		[track('Lakhwinder Wadali', 'Charkha', 340), hit('Mukhtar Sahota', 'Charka', 341)],
		[track('Rajat Nagpal', 'Hum Toh Deewane', 181), hit('Yasser Desai', 'Hum Toh Deewane', 182)],
		[track('Chuck Berry', 'Run Rudolph Run', 162), hit('Speed Geek', 'Run Rudolph Run', 141)],
		// A piece of a band's own name is another artist.
		[track('AC/DC', 'Thunderstruck', 292), hit('AC', 'Thunderstruck', 292)],
		[track('Earth, Wind & Fire', 'September', 215), hit('Fire', 'September', 215)],
		[track('Wind', 'September', 215), hit('Earth, Wind & Fire', 'September', 215)],
		// Another take or version of the title.
		[track('Jay Wheeler', 'De Lejitos', 207), hit('Jay Wheeler & Omar Courtz', 'De Lejitos - Remix', 207)],
		[track('ATEEZ', 'Wonderland', 201), hit('ATEEZ', 'Wonderland - Japanese Ver.', 201)],
		// In brackets too, either side: the take is named, not dropped with the brackets.
		[track('Jung Kook', 'Seven', 184), hit('Jung Kook', 'Seven (English Ver.)', 185)],
		[track('Jung Kook', 'Seven (Live)', 184), hit('Jung Kook', 'Seven', 185)],
		[track('Jung Kook', 'Seven (Remix)', 184), hit('Jung Kook', 'Seven (Live)', 185)],
		// A release tail doesn't excuse another length.
		[
			track('Wizzard', 'I Wish It Could Be Christmas Everyday', 278),
			hit('Wizzard', 'I Wish It Could Be Christmas Everyday - 2006 Remaster', 290)
		],
		// A Han title and its translation share no spelling the catalogue gives.
		[track('Faye Wong', '红豆', 254), hit('Faye Wong', 'Red Bean', 254)],
		// A romanized Hangul title that is not the hit's.
		[track('Agust D', '해금', 169), hit('Agust D', 'Daechwita', 169)]
	];
	for (const [t, h] of cases) expect(hitMatches(h, t), `${t.artist} - ${t.title}`).toBe(false);
});
