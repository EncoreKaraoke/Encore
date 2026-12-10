// T-07 (TV-32, TV-35): whether this page may play sound. The page's one AudioContext is resumed on load; still
// suspended a second later means the browser wants a gesture first, so the main screen shows T-07. A press resumes it
// inside the gesture and plays 50 ms of silence through it. See docs/FRONTEND.md#t-07-tap-for-sound.

/** A context still suspended this long after its resume is blocked (T-07 §1). */
export const BLOCKED_AFTER_MS = 1_000;

export type SoundCtx = Pick<
	AudioContext,
	'state' | 'resume' | 'sampleRate' | 'createBuffer' | 'createBufferSource' | 'destination' | 'addEventListener'
> &
	Partial<Pick<AudioContext, 'removeEventListener'>>;

/** Tells `onChange` 'blocked' once the context has stayed suspended past the threshold, and 'ok' whenever it runs.
 *  The check runs again each time the page is shown (#2779): a resume refused then brings T-07 up. A hidden page is
 *  suspended on purpose (TV-43), so no check runs while it is hidden. Returns the teardown. */
export function watchSound(
	ctx: SoundCtx,
	onChange: (audio: 'ok' | 'blocked') => void,
	timers: { setTimeout: typeof setTimeout; clearTimeout: typeof clearTimeout } = globalThis,
	doc: Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'> = document
): () => void {
	const check = () => onChange(ctx.state === 'running' ? 'ok' : 'blocked');
	let timer: ReturnType<typeof setTimeout> | undefined;
	// T-07 §12: a context the WebView suspends mid-night with the page shown is checked again a second later, so T-07
	// returns. clock.ts suspends it only while hidden, where `arm` sets no check.
	const onState = () => (ctx.state === 'running' ? onChange('ok') : arm());
	const arm = () => {
		timers.clearTimeout(timer);
		timer = doc.hidden ? undefined : timers.setTimeout(check, BLOCKED_AFTER_MS);
	};
	void ctx.resume().catch(() => {});
	arm();
	ctx.addEventListener('statechange', onState);
	doc.addEventListener('visibilitychange', arm);
	return () => {
		timers.clearTimeout(timer);
		ctx.removeEventListener?.('statechange', onState);
		doc.removeEventListener('visibilitychange', arm);
	};
}

/** Call inside the press: resumes the context and plays 50 ms of silence through it (TV-35). Resolves whether it now
 *  runs; a WebView that still refuses leaves T-07 up for another press. */
export async function unlock(ctx: SoundCtx): Promise<boolean> {
	const resumed = ctx.resume().catch(() => {});
	const silence = ctx.createBufferSource();
	silence.buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.05), ctx.sampleRate);
	silence.connect(ctx.destination);
	silence.start();
	await resumed;
	return ctx.state === 'running';
}
