// TV-43, TVS-34: hidden or `pagehide` stops the frame chain and every rotation and hold timer and lets the wake lock
// go (the song plays on; the audio context suspends only between songs, #3585); visible or `pageshow` brings them back
// (holds to their own deadlines) and asks
// the server for the room whole again, so the screen re-renders from a snapshot, not from what it held.
import { startLoop, stopLoop } from './frame';
import { tvClock, type RotationClock } from './rotation-clock';
import { audioClock } from './clock';

export interface Lifecycle {
	doc: Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'>;
	win: Pick<Window, 'addEventListener' | 'removeEventListener'>;
	loop: { start: () => void; stop: () => void };
	clock: Pick<RotationClock, 'pause' | 'resume'>;
	audio: Pick<typeof audioClock, 'hidden' | 'shown'>;
	/** The page's socket asks for a snapshot (`PartyClient.resync`). */
	resync: () => void;
}

/** Wire the page's loop, clocks and socket to its visibility; returns the unwire. */
export function pauseWhileHidden(o: Partial<Lifecycle> = {}): () => void {
	const doc = o.doc ?? document;
	const win = o.win ?? window;
	const loop = o.loop ?? { start: startLoop, stop: stopLoop };
	const clock = o.clock ?? tvClock;
	const audio = o.audio ?? audioClock;
	let asleep = false;
	const sleep = () => {
		asleep = true;
		loop.stop();
		clock.pause();
		audio.hidden();
	};
	const wake = () => {
		const hid = asleep;
		asleep = false;
		loop.start();
		clock.resume();
		audio.shown();
		// Only after a real hide: a page that never hid holds the room as it is.
		if (hid) o.resync?.();
	};
	const onVisibility = () => (doc.hidden ? sleep() : wake());
	doc.addEventListener('visibilitychange', onVisibility);
	win.addEventListener('pagehide', sleep);
	win.addEventListener('pageshow', onVisibility);
	if (doc.hidden) sleep();
	return () => {
		doc.removeEventListener('visibilitychange', onVisibility);
		win.removeEventListener('pagehide', sleep);
		win.removeEventListener('pageshow', onVisibility);
	};
}
