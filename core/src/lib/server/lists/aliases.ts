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
/** The separators a credit bills several artists with. "and" and "x" are left out: they are inside band names. */
const BILLING = /\s*(?:,|、|&|\/|\bwith\b|\bfeat\.?(?=\s)|\bft\.?(?=\s)|\bfeaturing\b)\s*/i;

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

/** The artists a credit bills, first-billed first, each with its alias in brackets ("정국 (Jung Kook)"). */
export function billedArtists(credit: string): string[][] {
	return credit
		.split(BILLING)
		.map((name) => {
			const alias = /\(([^)]+)\)/.exec(name)?.[1];
			const names = [name, ...(alias ? [alias] : [])].flatMap((n) => [tight(n), tight(romanizeHangul(n))]);
			return [...new Set(names.filter(Boolean))];
		})
		.filter((names) => names.length > 0);
}

/** One credit's first-billed artist is billed on the other, by any of its spellings. */
export function sameBilling(a: string, b: string): boolean {
	const [x, y] = [billedArtists(a), billedArtists(b)];
	const all = (c: string[][]) => new Set(c.flat());
	const hit = (first: string[] | undefined, other: Set<string>) => !!first?.some((n) => other.has(n));
	return hit(x[0], all(y)) || hit(y[0], all(x));
}
