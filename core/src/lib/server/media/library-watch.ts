// New files in the library folder show up without a restart (proposal 33, PR 5): one scan at a time, and a folder
// watch that asks for one. See docs/SERVER.md#managing-the-library.
import { existsSync, watch, type FSWatcher } from 'node:fs';

/** Runs `scan` one at a time. A call during a scan asks for exactly one more after it, and waits for that one. */
export function serialScan(scan: () => Promise<void>): () => Promise<void> {
	let running: Promise<void> | null = null;
	let again = false;
	const loop = async () => {
		do {
			again = false;
			await scan();
		} while (again);
	};
	return () => {
		if (running) {
			again = true;
			return running;
		}
		running = loop().finally(() => (running = null));
		return running;
	};
}

/**
 * Calls `onChange` once a burst of changes in `dir` has been quiet for `debounceMs`. A folder that is missing, or
 * goes away, is looked for again every `retryMs`, and its arrival counts as a change. Timers are unref'd and the
 * watch is not persistent, so it never holds the process open. Returns a stop function.
 */
export function watchLibrary(dir: string, onChange: () => void, debounceMs = 2_000, retryMs = 30_000): () => void {
	let watcher: FSWatcher | null = null;
	let debounce: ReturnType<typeof setTimeout> | undefined;
	let retry: ReturnType<typeof setTimeout> | undefined;
	let stopped = false;

	const later = (fn: () => void, ms: number) => {
		const t = setTimeout(fn, ms);
		t.unref?.();
		return t;
	};
	const changed = () => {
		clearTimeout(debounce);
		debounce = later(onChange, debounceMs);
	};
	const lost = () => {
		watcher?.close();
		watcher = null;
		retry = later(() => open(true), retryMs);
	};
	const open = (arrived: boolean) => {
		if (stopped) return;
		if (!existsSync(dir)) return void (retry = later(() => open(true), retryMs));
		try {
			watcher = watch(dir, { persistent: false }, () => (existsSync(dir) ? changed() : lost()));
		} catch {
			return void (retry = later(() => open(true), retryMs));
		}
		watcher.on('error', lost);
		if (arrived) changed();
	};
	open(false);
	return () => {
		stopped = true;
		watcher?.close();
		clearTimeout(debounce);
		clearTimeout(retry);
	};
}
