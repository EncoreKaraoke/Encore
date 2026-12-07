// ADM-SH-13 (AR-29): an unsaved admin form survives a lost session, as one sessionStorage entry per route that the
// page reads (and removes) after sign-in. sessionStorage, so it dies with the tab; it never holds the key (ADM-SH-14).

export const DRAFT_PREFIX = 'enc-admin-draft:';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** The storage key for a route: its pathname, so `?q=` or a fragment on the way back still finds it. */
export function draftKey(route: string): string {
	return DRAFT_PREFIX + new URL(route, 'http://x.invalid').pathname;
}

function browserStore(): Store | null {
	try {
		return typeof sessionStorage === 'undefined' ? null : sessionStorage;
	} catch {
		return null; // storage disabled: the draft is lost, the sign-in still works
	}
}

/** Keeps `draft` for `route`, replacing any older one. A full or blocked storage drops it silently. */
export function stashDraft(route: string, draft: unknown, store: Store | null = browserStore()): void {
	try {
		store?.setItem(draftKey(route), JSON.stringify({ v: 1, draft }));
	} catch {
		/* quota or private mode: nothing to restore later */
	}
}

/** Forgets the draft kept for `route`: it was saved, discarded, or left on purpose. */
export function dropDraft(route: string, store: Store | null = browserStore()): void {
	try {
		store?.removeItem(draftKey(route));
	} catch {
		/* blocked storage: nothing was kept */
	}
}

/** The draft kept for `route`, removed as it is read so it comes back once; null when none or unreadable. */
export function takeDraft<T>(route: string, store: Store | null = browserStore()): T | null {
	const key = draftKey(route);
	let raw: string | null;
	try {
		raw = store?.getItem(key) ?? null;
		store?.removeItem(key);
	} catch {
		return null;
	}
	if (!raw) return null;
	try {
		const parsed = JSON.parse(raw) as { v?: unknown; draft?: T };
		return parsed.v === 1 && parsed.draft !== undefined ? parsed.draft : null;
	} catch {
		return null;
	}
}
