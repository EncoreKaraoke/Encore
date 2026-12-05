// D-44's `tvBehind` on the new TV (#2558): what is behind the lyrics. `one` is the night's colour alone (the
// backdrop as it is); `beat` lays the song's three colours over it while a song with a picture is on; `viz` is T-04's
// visualizer band, live only where the box turned the `beat-visualizer` extra on (D-48), else its still fallback.
// Pure, so each is unit-tested.

/** The song's colours as the backdrop's image over the phase colour. Soft and low, so the lyrics keep their contrast,
 *  and scaled by the phase's glow strength, so late night dims it with the rest (`tvDimLate`). */
export function songWash(palette: readonly string[] | undefined): string | undefined {
	if (!palette || palette.length < 3) return undefined;
	const tint = (c: string, pct: number) =>
		`color-mix(in srgb, ${c} calc(${pct}% * var(--enc-phase-glow-strength, 1)), transparent)`;
	const [a, b, c] = palette;
	return [
		`radial-gradient(90% 80% at 12% 100%, ${tint(a!, 34)}, transparent 70%)`,
		`radial-gradient(80% 70% at 92% 0%, ${tint(b!, 28)}, transparent 70%)`,
		`linear-gradient(180deg, transparent 40%, ${tint(c!, 16)})`
	].join(', ');
}

/** The level a still visualizer band shows: the song's mean energy, 0..1 (D-48's fallback: "at the level the canvas
 *  would average"). A song with no energy record shows a low band. */
export function meanLevel(energy: readonly number[] | undefined): number {
	if (!energy?.length) return 0.25;
	return Math.min(1, Math.max(0, energy.reduce((s, e) => s + e, 0) / energy.length / 255));
}

/** The live band's bar heights at `sec`: the level each second around it, newest on the right, 0..1. */
export function barsAt(energy: readonly number[], sec: number, count: number): number[] {
	const at = Math.max(0, sec);
	return Array.from({ length: count }, (_, i) => {
		const t = at - (count - 1 - i);
		const lo = Math.floor(t);
		if (lo < 0 || lo >= energy.length) return 0;
		const hi = Math.min(energy.length - 1, lo + 1);
		const f = t - lo;
		return (energy[lo]! * (1 - f) + energy[hi]! * f) / 255;
	});
}
