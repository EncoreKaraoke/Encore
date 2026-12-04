// AR-34: the confirms and event sheets showing now, newest last. They have no history entry, so the shell's sheet host
// (useSheetHost in lib/client/shell/history.svelte.ts) cancels a Back while any is open and closes the newest. The
// sheet itself holds Back while it shows, so no screen can forget to.

const open: (() => void)[] = [];

/** Call while a confirm or event sheet shows; `close` runs on Back. Returns the release, for when it closes. */
export function holdBack(close: () => void): () => void {
	open.push(close);
	return () => {
		const i = open.lastIndexOf(close);
		if (i >= 0) open.splice(i, 1);
	};
}

/** The sheet host's half: close the newest open sheet. False when none is open, so Back goes on as usual. */
export function closeNewest(): boolean {
	const close = open.at(-1);
	close?.();
	return !!close;
}
