// T-08 (TV-35): the test tone through the page's one AudioContext, never an `<audio>` element. The Ready chime's two
// rising bells (chime.ts), rendered once off the main thread into a buffer that one AudioBufferSourceNode plays.
type ToneCtx = Pick<AudioContext, 'state' | 'resume' | 'sampleRate' | 'destination' | 'createBufferSource'>;

/** How long a resume may take before the TV reads as locked: a browser that wants a gesture never resolves it. */
export const RESUME_MS = 400;
/** The tone's length, s (T-08 §5: about 2 s). */
export const TONE_SEC = 2;
/** Each bell: its pitch, when it rings, s. */
const BELLS: [number, number][] = [
	[880, 0],
	[1320, 0.18]
];

/** The two bells on an OfflineAudioContext: rendered on the audio thread, so no sample is computed in a frame. */
function render(rate: number): Promise<AudioBuffer> {
	const off = new OfflineAudioContext(1, Math.ceil(rate * TONE_SEC), rate);
	for (const [hz, at] of BELLS) {
		const osc = off.createOscillator();
		const gain = off.createGain();
		osc.frequency.value = hz;
		gain.gain.setValueAtTime(0.0001, at);
		gain.gain.exponentialRampToValueAtTime(0.3, at + 0.02);
		gain.gain.exponentialRampToValueAtTime(0.0001, TONE_SEC - 0.05);
		osc.connect(gain).connect(off.destination);
		osc.start(at);
		osc.stop(TONE_SEC);
	}
	return off.startRendering();
}

export interface ToneDeps {
	wait: (ms: number) => Promise<void>;
	render: (rate: number) => Promise<AudioBuffer>;
}
const browser: ToneDeps = { wait: (ms) => new Promise((r) => setTimeout(r, ms)), render };

// One rendering per page: a second test plays the same buffer.
let rendered: { rate: number; buf: Promise<AudioBuffer> } | null = null;

/** Plays the tone; resolves to its length in s, or null when the context stays locked (the TV says so, T-07). */
export async function playTestTone(ctx: ToneCtx, deps: ToneDeps = browser): Promise<number | null> {
	if (ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => {}), deps.wait(RESUME_MS)]);
	if (ctx.state !== 'running') return null;
	if (rendered?.rate !== ctx.sampleRate) rendered = { rate: ctx.sampleRate, buf: deps.render(ctx.sampleRate) };
	const src = ctx.createBufferSource();
	src.buffer = await rendered.buf;
	src.connect(ctx.destination);
	src.start();
	return TONE_SEC;
}
