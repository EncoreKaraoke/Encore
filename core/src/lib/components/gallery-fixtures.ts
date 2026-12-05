// THE GALLERY'S FIXTURES — data, not markup, so `lib/gallery/Gallery.svelte` is only the SHOWING of components and a
// test can assert against the same values the gallery renders.
//
// STILL DEV-ONLY: the gallery is a `.devsvelte` route the build never sees, and nothing in the product imports this.
import { SINGER_COLORS, type SongProfile } from '$lib/contract';

// Fixture singer colours: DATA (a guest's chosen accent), not theme tokens, but taken from the palette by index so a
// reorder cannot leave the gallery demoing a colour the app can no longer produce.
export const PINK = SINGER_COLORS[1];
export const GREEN = SINGER_COLORS[2];

// A chorus that lives high, so the histogram weight is visibly lopsided (index 0 = lowMidi = 48/C3); p05..p95 is the
// solid block, low/high the whiskers.
export const profileFull: SongProfile = {
	keyTonic: 7, // G
	keyMode: 'major',
	keyConfidence: 0.82,
	lowMidi: 48, // C3
	highMidi: 72, // C5
	p05Midi: 55, // G3
	p95Midi: 67, // G4
	// 25 semitones C3..C5, weighted upper-middle.
	histogram: [2, 3, 4, 5, 6, 9, 14, 20, 26, 30, 28, 22, 15, 10, 7, 5, 4, 3, 2, 1, 1, 0, 0, 0, 0],
	loudnessLufs: -11.2 // a loud modern master, for the level half of the profile
};
/** Range known, weight unknown: the block must degrade to a flat fill. */
export const profileNoHistogram: SongProfile = { ...profileFull, histogram: null };
/** A key but no measured range, as a silent or instrumental stem gives. The bar renders NOTHING. */
export const profileKeyOnly: SongProfile = {
	keyTonic: 2, // D
	keyMode: 'minor',
	keyConfidence: 0.71,
	lowMidi: null,
	highMidi: null,
	p05Midi: null,
	p95Midi: null,
	histogram: null,
	loudnessLufs: null // unmeasurable level too — never a default, so nothing normalizes it
};
