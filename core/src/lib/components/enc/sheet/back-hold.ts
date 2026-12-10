// AR-34: the confirms and event sheets showing now, newest last. They have no history entry, so the shell's sheet host
// (useSheetHost in lib/client/shell/history.svelte.ts) cancels a Back while any is open and closes the newest. The
// sheet itself holds Back while it shows, so no screen can forget to. `heldSheets.open` says whether any is up, so
// the toaster counts them as a sheet as it does a sheet on a history entry (S-05 §3, #2793).
import { createSubscriber } from 'svelte/reactivity';

/** The history entry a sheet opened on: SvelteKit's own index and navigation in `history.state`. */
interface Entry {
	at?: number;
	nav?: number;
}
const entryOf = (state: unknown): Entry => {
	const s = (state ?? {}) as Record<string, unknown>;
	const num = (v: unknown) => (typeof v === 'number' ? v : undefined);
	return { at: num(s['sveltekit:history']), nav: num(s['sveltekit:navigation']) };
};

const open: ({ close: () => void; sheet: boolean } & Entry)[] = [];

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
		return open.some((h) => h.sheet);
	}
};

/** Call while a confirm or event sheet shows; `close` runs on Back. Returns the release, for when it closes.
 *  `sheet: false` (an info popover) holds Back without counting as a sheet, so toasts stay where they are. */
export function holdBack(close: () => void, { sheet = true }: { sheet?: boolean } = {}): () => void {
	open.push({ close, sheet, ...entryOf(globalThis.history?.state) });
	tell();
	return () => {
		const i = open.findLastIndex((h) => h.close === close);
		if (i >= 0) {
			open.splice(i, 1);
			tell();
		}
	};
}

/** Resolves once no confirm or event sheet shows, so a toast fired from a confirm's action is placed as the page
 *  places it, not over a sheet (#5364). */
export function sheetsClosed(): Promise<void> {
	return new Promise((done) => {
		const check = () => {
			if (open.some((h) => h.sheet)) return;
			changed.delete(check);
			done();
		};
		changed.add(check);
		queueMicrotask(check);
	});
}

/** The sheet host's half: close the newest open sheet. False when none is open, so Back goes on as usual. */
export function closeNewest(): boolean {
	const held = open.at(-1);
	held?.close();
	return !!held;
}

/** The sheet host's half for a pop SvelteKit keeps on the page (a shallow entry, such as the drawer's), which never
 *  reaches beforeNavigate: closes the newest sheet when the pop left the entry it opened on, and returns the step
 *  back to that entry (0 when there is nothing to do). */
export function closeOnShallowPop(state: unknown): number {
	const held = open.at(-1);
	const to = entryOf(state);
	if (held?.at === undefined || to.at === undefined || to.nav !== held.nav || to.at === held.at) return 0;
	held.close();
	return held.at - to.at;
}
