// The device preference every surface may read (AR-17b): reduce motion. It shares the `enc-device` record with the
// client-only device state (01 §4.5) and never reaches the box (AR-43). Encore has one text size (#5848).

export const DEVICE_KEY = 'enc-device';
export const DEVICE_VERSION = 1;

export interface Prefs {
	reduceMotion: boolean;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** The stored record, or `{}` when it is missing, unreadable or another version (whose key is then removed). */
export function readDevice(store: Store): Record<string, unknown> {
	try {
		const raw = store.getItem(DEVICE_KEY);
		if (raw === null) return {};
		const rec: unknown = JSON.parse(raw);
		if (rec && typeof rec === 'object' && (rec as { v?: unknown }).v === DEVICE_VERSION) {
			return rec as Record<string, unknown>;
		}
		store.removeItem(DEVICE_KEY);
	} catch {
		// Private mode can throw on access; the defaults stand.
	}
	return {};
}

/** Merges `patch` into the stored record. A failed write keeps the setting for this page only. */
export function writeDevice(store: Store, patch: Record<string, unknown>): void {
	try {
		store.setItem(DEVICE_KEY, JSON.stringify({ ...readDevice(store), ...patch, v: DEVICE_VERSION }));
	} catch {
		// Storage full or blocked: nothing to recover.
	}
}

export function prefsFrom(rec: Record<string, unknown>): Prefs {
	return { reduceMotion: rec.reduceMotion === true };
}

/** The same attribute app.html's pre-paint script sets (AR-44). */
export function applyPrefs(root: Pick<HTMLElement, 'setAttribute' | 'removeAttribute'>, p: Prefs): void {
	if (p.reduceMotion) root.setAttribute('data-motion', 'reduce');
	else root.removeAttribute('data-motion');
}

export const readPrefs = (store: Store): Prefs => prefsFrom(readDevice(store));

export function savePrefs(store: Store, root: Parameters<typeof applyPrefs>[0], p: Prefs): void {
	writeDevice(store, { reduceMotion: p.reduceMotion });
	applyPrefs(root, p);
}
