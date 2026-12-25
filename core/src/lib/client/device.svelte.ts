// This phone's own settings (01 §4.5, G-35): kept in `enc-device`, never sent to the box (AR-43). Reduce motion
// goes through $lib/design/prefs so admin and the TV can read it without client code (AR-17b).
import { browser } from '$app/environment';
import { SvelteSet } from 'svelte/reactivity';
import { readDevice, savePrefs, prefsFrom, writeDevice } from '$lib/design/prefs';
import type { CheckId } from '$lib/contract/checks';
import type { ShelfId } from '$lib/contract/shelves';
import { isShelfId } from '$lib/client/discover/discover';

export type HintKey = 'pill-hint' | 'pill-hint-again' | 'drawer-opened' | 'swipe-peek' | 'wait-coach' | 'round-hint';

const store = () => (browser ? localStorage : undefined);

class Device {
	reduceMotion = $state(false);
	buzz = $state(true);
	bigLyrics = $state(false);
	seenHints = new SvelteSet<string>();
	hintSongsAt = $state<number | null>(null);
	/** Session only: not stored. */
	reactionsOpen = $state(false);
	hiddenChecks = $state<Record<string, CheckId[]>>({});
	/** ENC-NGW-001: the wide canvas's Line pane folded, or unset until it is first folded or opened here. */
	lineFolded = $state<boolean | null>(null);
	/** AT-W-30: the home shelves this phone turned off in Home shelves ("Just on this device"). */
	hiddenShelves = new SvelteSet<ShelfId>();

	constructor() {
		const s = store();
		if (!s) return;
		const rec = readDevice(s);
		this.reduceMotion = prefsFrom(rec).reduceMotion;
		if (typeof rec.buzz === 'boolean') this.buzz = rec.buzz;
		this.bigLyrics = rec.bigLyrics === true;
		if (Array.isArray(rec.seenHints)) for (const k of rec.seenHints) if (typeof k === 'string') this.seenHints.add(k);
		if (typeof rec.hintSongsAt === 'number') this.hintSongsAt = rec.hintSongsAt;
		if (typeof rec.lineFolded === 'boolean') this.lineFolded = rec.lineFolded;
		if (Array.isArray(rec.hiddenShelves)) {
			for (const id of rec.hiddenShelves) if (isShelfId(id)) this.hiddenShelves.add(id);
		}
		if (rec.hiddenChecks && typeof rec.hiddenChecks === 'object') {
			this.hiddenChecks = rec.hiddenChecks as Record<string, CheckId[]>;
		}
	}

	setReduceMotion(v: boolean) {
		this.reduceMotion = v;
		this.#savePrefs();
	}
	setBuzz(v: boolean) {
		this.buzz = v;
		this.#save({ buzz: v });
	}
	setBigLyrics(v: boolean) {
		this.bigLyrics = v;
		this.#save({ bigLyrics: v });
	}
	setLineFolded(v: boolean) {
		this.lineFolded = v;
		this.#save({ lineFolded: v });
	}
	/** AT-W-30's Show on home: this phone only. */
	setShelfShown(id: ShelfId, shown: boolean) {
		if (shown) this.hiddenShelves.delete(id);
		else this.hiddenShelves.add(id);
		this.#save({ hiddenShelves: [...this.hiddenShelves] });
	}
	seeHint(key: HintKey, songCount?: number) {
		this.seenHints.add(key);
		if (key === 'pill-hint' && songCount !== undefined) this.hintSongsAt = songCount;
		this.#save({ seenHints: [...this.seenHints], hintSongsAt: this.hintSongsAt });
	}
	/** "Hide on my phone" (H-04): per night, so a new night shows the warning again; older nights are dropped. */
	hideCheck(nightId: string, id: CheckId) {
		const ids = this.hiddenChecks[nightId] ?? [];
		if (ids.includes(id)) return;
		this.hiddenChecks = { [nightId]: [...ids, id] };
		this.#save({ hiddenChecks: this.hiddenChecks });
	}
	/** "Show it again" (H-04 §6). */
	showCheck(nightId: string, id: CheckId) {
		const ids = this.hiddenChecks[nightId] ?? [];
		if (!ids.includes(id)) return;
		this.hiddenChecks = { [nightId]: ids.filter((x) => x !== id) };
		this.#save({ hiddenChecks: this.hiddenChecks });
	}
	isHidden(nightId: string, id: CheckId): boolean {
		return this.hiddenChecks[nightId]?.includes(id) ?? false;
	}
	/** The checks this phone hid tonight, as `toFixOf`'s filter. */
	hiddenOn(nightId: string | undefined): (id: CheckId) => boolean {
		return (id) => (nightId ? this.isHidden(nightId, id) : false);
	}

	#savePrefs() {
		const s = store();
		if (s) savePrefs(s, document.documentElement, { reduceMotion: this.reduceMotion });
	}
	#save(patch: Record<string, unknown>) {
		const s = store();
		if (s) writeDevice(s, patch);
	}
}

export const device = new Device();
