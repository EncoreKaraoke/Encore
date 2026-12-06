// The TV's media elements, whether or not they are in the DOM. The new TV plays its song through a detached
// `new Audio()` (stage/page-audio.ts), so `querySelectorAll('audio')` finds nothing there; this records every
// element `play()` is called on, before app code runs. Test-only: the app is unchanged.
import type { BrowserContext, Page } from '@playwright/test';

export interface MediaReading {
	/** `AUDIO` or `VIDEO`: WebKit decodes FLAC in an `<audio>` only. */
	tag: string;
	src: string;
	paused: boolean;
	muted: boolean;
	volume: number;
	currentTime: number;
	duration: number;
	readyState: number;
	ended: boolean;
	/** Bytes the decoder has taken in (Chromium only), or null. */
	decoded: number | null;
	error: { code: number; message: string } | null;
	/** Whether the element is in the document, as the old TV's are and the new TV's is not. */
	inDom: boolean;
}

/** Install before the page loads (`openTv()` does it for every TV it opens). */
export async function trackMedia(target: Page | BrowserContext): Promise<void> {
	await target.addInitScript(() => {
		const seen = new Set<HTMLMediaElement>();
		Object.defineProperty(window, '__encMedia', { value: seen, configurable: true });
		const play = HTMLMediaElement.prototype.play;
		HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
			seen.add(this);
			return play.call(this);
		};
	});
}

/** Every element played so far on this page, in the order first played. Empty when `trackMedia` was not installed. */
export function playedMedia(page: Page): Promise<MediaReading[]> {
	return page.evaluate(() => {
		const seen = (window as unknown as { __encMedia?: Set<HTMLMediaElement> }).__encMedia;
		return [...(seen ?? [])].map((raw) => {
			const el = raw as HTMLMediaElement & { webkitAudioDecodedByteCount?: number };
			return {
				tag: el.tagName,
				src: el.currentSrc || el.getAttribute('src') || '',
				paused: el.paused,
				muted: el.muted,
				volume: el.volume,
				currentTime: el.currentTime,
				duration: el.duration,
				readyState: el.readyState,
				ended: el.ended,
				decoded: el.webkitAudioDecodedByteCount ?? null,
				error: el.error ? { code: el.error.code, message: el.error.message } : null,
				inDom: el.isConnected
			};
		});
	});
}
