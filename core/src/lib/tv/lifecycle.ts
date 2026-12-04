// TV-43, TVS-34: hidden or `pagehide` stops the frame chain and every rotation and hold timer; visible or `pageshow`
// brings them back (holds to their own deadlines). The socket is PartyClient's and is not touched here.
import { startLoop, stopLoop } from './frame';
import { tvClock, type RotationClock } from './rotation-clock';

interface Loop {
	start: () => void;
	stop: () => void;
}

const frameLoop: Loop = { start: startLoop, stop: stopLoop };

/** Wire the page's loop and clock to its visibility; returns the unwire. */
export function pauseWhileHidden(
	doc: Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'> = document,
	win: Pick<Window, 'addEventListener' | 'removeEventListener'> = window,
	loop: Loop = frameLoop,
	clock: Pick<RotationClock, 'pause' | 'resume'> = tvClock
): () => void {
	const sleep = () => {
		loop.stop();
		clock.pause();
	};
	const wake = () => {
		loop.start();
		clock.resume();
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
