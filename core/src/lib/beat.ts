/** D-26: one beat of the song on stage in ms, for the phone's beat ring and the TV's beat dots; null without a tempo.
 *  Held to a range a pulse can read: very fast songs pulse on every other beat, very slow ones twice a beat. */
export function beatMsOf(bpm: number | null | undefined): number | null {
	if (!bpm || !Number.isFinite(bpm) || bpm <= 0) return null;
	let ms = 60_000 / bpm;
	while (ms < 300) ms *= 2;
	while (ms > 1200) ms /= 2;
	return Math.round(ms);
}
