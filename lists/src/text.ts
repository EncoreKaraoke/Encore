// What two names of one song share (proposal 33, #6103): the keys the matcher compares, and core's "Same song?"
// with it (core's `media/same-song.ts` re-exports them). See docs/SERVER.md#same-song.

/** A lead-in or a fade apart is one song; a live take or an extended mix is not. */
export const SAME_SONG_SECONDS = 5;

const NOISE = /\b(official|music|lyrics?|video|audio|karaoke|instrumental|hd|4k|mv|remaster(ed)?|version)\b/g;

/** Compatibility forms unfolded and accents on Latin and Greek letters dropped ("Beyoncé" is "Beyonce", "Ελλάδα" is
 *  "Ελλαδα"); every other script's marks kept, so ガクト (a voiced ガ) is never カクト and й is never и. */
export const foldLatin = (s: string): string =>
	s
		.normalize('NFKD')
		.replace(/([\p{Script=Latin}\p{Script=Greek}])[\u0300-\u036f]+/gu, '$1')
		.normalize('NFC');

/** A title or artist reduced to what two uploads of one song share: no case, accents, brackets, "feat." or video
 *  words. Letters of every script stay, so 東京 and Tokyo never match each other, and a mark stays with its letter
 *  (a Thai or Indic vowel sign is part of the word, never a space). A mark on no letter, like an emoji's U+FE0F in
 *  "Song ❤️", goes with the symbol it sat on. */
export function songKey(s: string): string {
	return foldLatin(s)
		.toLowerCase()
		.replace(/[([{【「].*?[)\]}】」]/g, ' ')
		.replace(/\s(feat|ft)\.?\s.*$/, ' ')
		.replace(NOISE, ' ')
		.replace(/(?<![\p{L}\p{M}])\p{M}+/gu, '')
		.replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
		.trim();
}
