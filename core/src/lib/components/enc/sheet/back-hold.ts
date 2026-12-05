// AR-34: the confirms and event sheets showing now, newest last. They have no history entry, so the shell's sheet host
// (useSheetHost in lib/client/shell/history.svelte.ts) cancels a Back while any is open and closes the newest. The
// sheet itself holds Back while it shows, so no screen can forget to. `heldSheets.open` says whether any is up, so
// the toaster counts them as a sheet as it does a sheet on a history entry (S-05 §3, #2793).
import { createSubscriber } from 'svelte/reactivity';

const open: (() => void)[] = [];

const changed = new Set<() => void>();
const subscribe = createSubscriber((update) => {
	changed.add(update);
	return () => changed.delete(update);
});
const tell = () => {
	for (const update of changed) update();
};

/** Whether a confirm or event sheet shows now; reactive in components and effects. */
export const heldSheets = {
	get open(): boolean {
		subscribe();
		return open.length > 0;
	}
};

/** Call while a confirm or event sheet shows; `close` runs on Back. Returns the release, for when it closes. */
export function holdBack(close: () => void): () => void {
	open.push(close);
	tell();
	return () => {
		const i = open.lastIndexOf(close);
		if (i >= 0) {
			open.splice(i, 1);
			tell();
		}
	};
}

/** The sheet host's half: close the newest open sheet. False when none is open, so Back goes on as usual. */
export function closeNewest(): boolean {
	const close = open.at(-1);
	close?.();
	return !!close;
}
