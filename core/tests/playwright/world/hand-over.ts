// TV-78 (DL-OWN-22) and 04 §9 Handoff silence: the hand-over's marks, taken by the page on its own frames. When the
// scene first showed T-03 and then T-04, the song's time at T-04, the first frame the stage's output (the analyser on
// its one AudioContext) went above −50 dBFS, and whether that one AudioContext carried all of it.
import type { Page } from '@playwright/test';

export type HandOver = {
	t03: number | null;
	t04: number | null;
	audible: number | null;
	songAtT04: number | null;
	oneContext: boolean;
};

/** An init script (`openTvRoom`'s `init`): marks `window.__handOver` every frame from the page's first. */
export function markHandOver() {
	type Stage = { ctx: AudioContext; tap: AnalyserNode; el: HTMLAudioElement };
	const w = window as unknown as { __handOver: HandOver; encStageAudio?: Stage };
	const h: HandOver = { t03: null, t04: null, audible: null, songAtT04: null, oneContext: true };
	w.__handOver = h;
	const floor = 10 ** (-50 / 20);
	let ctx: AudioContext | undefined;
	let buf: Float32Array<ArrayBuffer> | undefined;
	const frame = (now: number) => {
		const screen = document.querySelector('main.scene')?.getAttribute('data-screen');
		const a = w.encStageAudio;
		if (screen === 'T-03' && h.t03 === null) h.t03 = now;
		if (a) {
			ctx ??= a.ctx;
			if (a.ctx !== ctx) h.oneContext = false;
		}
		if (screen === 'T-04' && h.t04 === null) {
			h.t04 = now;
			h.songAtT04 = a ? a.el.currentTime : null;
		}
		if (a && h.t03 !== null && h.audible === null) {
			buf ??= new Float32Array(a.tap.fftSize);
			a.tap.getFloatTimeDomainData(buf);
			if (buf.some((v) => Math.abs(v) > floor)) h.audible = now;
		}
		if (h.t04 === null || h.audible === null) requestAnimationFrame(frame);
	};
	requestAnimationFrame(frame);
}

export const handOver = (page: Page) => page.evaluate(() => (window as unknown as { __handOver: HandOver }).__handOver);
