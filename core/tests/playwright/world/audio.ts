// Real, decodable audio EMITTED rather than encoded, because the box a run lands on may have a decode-only
// ffmpeg and there is no guarantee of flac/sox/lame. A RIFF header is 44 documented bytes and s16le samples
// are integers, so this needs nothing installed, and `wav: 'audio/wav'` is already in the media route's
// content-type map.
import { TV_BRANCHES } from './tv-branches';

export interface ToneOptions {
	seconds?: number;
	/** Summed sine partials. A chord rather than noise, so a human opening the artifact hears something. */
	hz?: number[];
	rate?: number;
	amp?: number;
}

/** One 16-bit PCM WAV, mono, 44.1 kHz. */
export function tone({ seconds = 8, hz = [220, 277.18, 329.63], rate = 44100, amp = 0.28 }: ToneOptions = {}): Buffer {
	const n = Math.floor(seconds * rate);
	const bytes = Buffer.alloc(44 + n * 2);

	bytes.write('RIFF', 0, 'ascii');
	bytes.writeUInt32LE(36 + n * 2, 4); // everything after this field
	bytes.write('WAVE', 8, 'ascii');
	bytes.write('fmt ', 12, 'ascii');
	bytes.writeUInt32LE(16, 16); // fmt chunk size
	bytes.writeUInt16LE(1, 20); // 1 = PCM, uncompressed
	bytes.writeUInt16LE(1, 22); // channels
	bytes.writeUInt32LE(rate, 24);
	bytes.writeUInt32LE(rate * 2, 28); // byte rate = rate * channels * bytesPerSample
	bytes.writeUInt16LE(2, 32); // block align
	bytes.writeUInt16LE(16, 34); // bits per sample
	bytes.write('data', 36, 'ascii');
	bytes.writeUInt32LE(n * 2, 40);

	// A short fade at each end, so a decoder is never handed a discontinuity it could clamp.
	const fade = Math.min(Math.floor(rate * 0.05), Math.floor(n / 2));
	for (let i = 0; i < n; i++) {
		const t = i / rate;
		let s = 0;
		for (const f of hz) s += Math.sin(2 * Math.PI * f * t);
		s = (s / hz.length) * amp;
		const env = Math.min(1, i / fade, (n - i) / fade);
		bytes.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(s * env * 32767))), 44 + i * 2);
	}
	return bytes;
}

let song: Buffer | undefined;
/** A 240 s stage song, one 440 Hz partial at 22.05 kHz: longer than any T-04 test, so the song clock never wraps back
 *  to the first line, as the harness's 8 s default does. Built once per worker. */
export const songWav = (): Buffer => (song ??= tone({ seconds: 240, hz: [440], rate: 22050 }));

/** Answers a routed media request as the box's media route does, byte ranges included, so the element can seek into
 *  the file (a plain `fulfill` serves no ranges, and a seek past what is buffered then lands at 0). */
export function serveAudio(route: import('@playwright/test').Route, body: Buffer): Promise<void> {
	const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers()['range'] ?? '');
	if (!range)
		return route.fulfill({ status: 200, contentType: 'audio/wav', headers: { 'accept-ranges': 'bytes' }, body });
	const start = Number(range[1]);
	const end = range[2] ? Math.min(Number(range[2]), body.length - 1) : body.length - 1;
	return route.fulfill({
		status: 206,
		contentType: 'audio/wav',
		headers: { 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${body.length}` },
		body: body.subarray(start, end + 1)
	});
}

/** T-04's stage plays through the page's one AudioContext, and its song clock is that context's time. Headless
 *  Chromium sometimes builds it suspended; `soundOn` (world/sound-on.ts) resumes it within ~200 ms of activation. A
 *  spec that needs the song moving at a known moment resumes the real context once the player exists; a
 *  CDP evaluation carries a user gesture, as a tap would (world/autoplay.ts), so the resume is allowed. On a build
 *  without `encStageAudio` (ENCORE_TV_FIXTURES=0, #3785) it resumes the context `soundOn` saw made instead, so the
 *  page needs `soundOn` installed there; with no handle in 15 s it fails saying which one is missing. */
export async function resumeStageAudio(page: import('@playwright/test').Page): Promise<void> {
	const handle = TV_BRANCHES ? 'encStageAudio' : '__soundOnContext';
	await page
		.waitForFunction((h) => h in globalThis, handle, { timeout: 15_000 })
		.catch(() => {
			throw new Error(
				TV_BRANCHES
					? 'resumeStageAudio: no `encStageAudio` after 15 s: is the build ENCORE_FIXTURES=1, and has the stage mounted?'
					: 'resumeStageAudio: no `__soundOnContext` after 15 s: with ENCORE_TV_FIXTURES=0 the page needs `soundOn` (world/sound-on.ts) installed before it loads'
			);
		});
	await page.evaluate((h) => {
		const g = globalThis as unknown as { encStageAudio?: { ctx: AudioContext }; __soundOnContext?: AudioContext };
		return (h === 'encStageAudio' ? g.encStageAudio!.ctx : g.__soundOnContext!).resume();
	}, handle);
}

/** Digital silence at the exact 16-bit floor the silence guard looks for. Its purpose is to be REFUSED. */
export function silence({ seconds = 8, rate = 44100 }: Pick<ToneOptions, 'seconds' | 'rate'> = {}): Buffer {
	return tone({ seconds, rate, amp: 0, hz: [1] });
}
