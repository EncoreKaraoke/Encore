// The names one song goes by across catalogues (#6103), for the matcher's strict check. Each rule is a fixed
// rewrite the catalogues themselves make, never a similarity score: a version tag after " - ", a bilingual
// "原題 - Title", a Hangul title in Revised Romanization, the billed artists of a credit and an alias in brackets.
// Two names match only when one of these spellings is equal. See docs/arch/06-lists.md#5-one-matcher-whatever-the-provider.
import { songKey } from '../media/same-song';

/** A " - " tail that names a release, not a different take: "Explicit Ver.", "2006 Remaster", "Single Version". A
 *  remix, live take, edit or language version is another recording and keeps its tail. */
const RELEASE_TAIL =
	/\s+-\s+((?:explicit|clean|ver\.?|version|remaster(?:ed)?|re-?mastered|digitally|single|mono|stereo|original|album|\d{4})\s*)+$/i;
const CJK = /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}]/u;
/** A guest's billing: always a split. */
const FEATURING = /\s*(?:\bwith\b|\bfeat\.?(?=\s)|\bft\.?(?=\s)|\bfeaturing\b)\s*/i;
/** Two artists joined: a comma, or a spaced `&` or `/` ("AC/DC" is one name). "and" and "x" are left out: they are
 *  inside band names. */
const JOINED = /\s*[,、]\s*|\s+[&/]\s+/;

// Revised Romanization of Hangul syllables (U+AC00-U+D7A3): initial, vowel, final.
const INITIAL = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
const VOWEL = 'a ae ya yae eo e yeo ye o wa wae oe yo u wo we wi yu eu ui i'.split(' ');
const CODA = ' k k k n n n t l k m l l l p l m p p t t ng t t k t p t'.split(' ');

/** Hangul syllables in Revised Romanization, everything else kept. shortcut: no sound-change rules beyond the
 *  syllable's own letters, so a title whose official spelling follows them stays a miss (the safe side). */
export function romanizeHangul(s: string): string {
	return s.replace(/[\uac00-\ud7a3]/g, (ch) => {
		const n = ch.charCodeAt(0) - 0xac00;
		return INITIAL[Math.floor(n / 588)]! + VOWEL[Math.floor((n % 588) / 28)]! + CODA[n % 28]!;
	});
}

/** A key with its spaces gone, so "Moose Wala" and "Moosewala" are one spelling. */
const tight = (s: string): string => songKey(s).replace(/\s+/g, '');

/** Every spelling of a title: as written, without a release tail, each side of a bilingual "原題 - Title", and the
 *  romanized Hangul of each. Empty keys are dropped. */
export function titleKeys(title: string): Set<string> {
	const forms = [title, title.replace(/\s*[([][^)\]]*[)\]]/g, '').replace(RELEASE_TAIL, '')];
	const dash = title.split(/\s+-\s+/);
	if (dash.length === 2 && CJK.test(dash[0]!) !== CJK.test(dash[1]!)) forms.push(...dash);
	return new Set(forms.flatMap((f) => [tight(f), tight(romanizeHangul(f))]).filter(Boolean));
}

/** A tag in brackets or after " - " that names another recording: a remix, a live take, an acoustic one, or a
 *  language version ("English Ver.", "Eng. Ver."). Whole words only: "Lively", "Liverpool" and "Remixes" are not
 *  takes. `songKey` drops brackets, so without this "(English Ver.)" was the original. Word edges are any Latin
 *  letter's, not ASCII `\b`'s: "ñeng Ver." is not "eng Ver.", and "Live版" is still live. */
const TAKE =
	/(?<![\p{Script=Latin}\p{N}])(?:(remix|live|acoustic)|([a-z]+)\.?\s+ver(?:sion)?)(?![\p{Script=Latin}\p{N}])/giu;
/** A language version's word or its short form, to one code: "Eng. Ver." and "English Version" are one take. */
const LANG: Record<string, string> = Object.fromEntries(
	Object.entries({
		en: 'english eng',
		ja: 'japanese jpn jp',
		ko: 'korean kor kr',
		zh: 'chinese chn cn mandarin',
		yue: 'cantonese',
		es: 'spanish esp',
		th: 'thai'
	}).flatMap(([code, words]) => words.split(' ').map((w) => [w, code]))
);

/** The takes a title names, as one comparable string: "" for the original. */
export function takesOf(title: string): string {
	// NFKC turns full-width （） into (); 【】 and 「」 have no half-width form.
	const s = title.normalize('NFKC');
	const tags = [...s.matchAll(/[([【「]([^)\]】」]*)[)\]】」]/g)].map((m) => m[1]!).concat(s.split(/\s+-\s+/).slice(1));
	const found = tags.flatMap((t) =>
		[...t.matchAll(TAKE)].flatMap((m) => {
			const lang = m[2] && LANG[m[2].toLowerCase()];
			return m[1] ? [m[1].toLowerCase()] : lang ? [`ver:${lang}`] : [];
		})
	);
	return [...new Set(found)].sort().join(',');
}

/** One billing's joined names, each with its spellings. A comma before "The" can sit inside one name ("Tyler, The
 *  Creator"), so the name before it is spelled whole too; the split stays, for "Kendrick Lamar, The Weeknd". */
function joinedNames(part: string): string[][] {
	const bits = part.split(new RegExp(`(${JOINED.source})`));
	const out: string[][] = [];
	for (let i = 0; i < bits.length; i += 2) {
		const next = bits[i + 2];
		const inName = bits[i + 1]?.includes(',') && next !== undefined && /^the\s/i.test(next);
		out.push(inName ? [bits[i]!, `${bits[i]} ${next}`] : [bits[i]!]);
	}
	return out;
}

/** The artists a credit bills, first-billed first, each with its alias in brackets ("정국 (Jung Kook)"). */
export function billedArtists(credit: string): string[][] {
	return credit
		.split(FEATURING)
		.flatMap(joinedNames)
		.map((forms) => {
			const alias = /\(([^)]+)\)/.exec(forms[0]!)?.[1];
			const names = [...forms, ...(alias ? [alias] : [])].flatMap((n) => [tight(n), tight(romanizeHangul(n))]);
			return [...new Set(names.filter(Boolean))];
		})
		.filter((names) => names.length > 0);
}

/** Both credits bill the same first artist, by any of its spellings ("Diljit Dosanjh" and "Diljit Dosanjh, Sia &
 *  David Guetta"). A second-billed artist counts only on a credit of two ("The Andrews Sisters" and "Bing Crosby &
 *  The Andrews Sisters"): from three names on, a later one may be a piece of a band's name ("Fire" in "Earth, Wind &
 *  Fire"). */
export function sameBilling(a: string, b: string): boolean {
	const [x, y] = [billedArtists(a), billedArtists(b)];
	const shares = (n: string[] | undefined, m: string[] | undefined) => !!n?.some((s) => m?.includes(s));
	const second = (one: string[][], two: string[][]) => one.length === 1 && two.length === 2 && shares(one[0], two[1]);
	return shares(x[0], y[0]) || second(x, y) || second(y, x);
}
