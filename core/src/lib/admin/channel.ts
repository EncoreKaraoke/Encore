// The admin page's one channel (ADM-SH-18, D-45): ST-004's PartyClient on `/ws?role=admin`, its deltas through the
// coalescer into the AdminStore. Snapshot on hello, resync on a rev gap or new epoch, backoff and 4401 are the
// client's. A dev or fixture build with an admin `?state=` (00-shell §7) loads that fixture instead and dials nothing.
import type { AdminSnapshot } from '$lib/contract/state';
import { PartyClient, type PartyClientOptions } from '$lib/party/client';
import { adminStore, type AdminStore } from './store.svelte';
import { createAdminCoalescer } from './coalesce';

// vite.config.ts `define`: true in dev and fixture builds only, so other builds drop the fixture import below.
declare const __ENCORE_FIXTURES__: boolean | undefined;
const fixturesBuilt = typeof __ENCORE_FIXTURES__ !== 'undefined' && __ENCORE_FIXTURES__;

export interface OpenAdminOptions {
	store?: AdminStore;
	/** The page's query, for `?state=` and `?at=` (fixture builds only). */
	search?: URLSearchParams;
	/** A WS close 4401 (ADM-SH-13): the layout stashes drafts and goes to `/admin/sign-in?expired=1&next=…`. */
	onExpired?: () => void;
	/** The admin layout's server-side AdminSnapshot, applied before the socket's own. */
	seed?: AdminSnapshot | null;
	/** For tests: everything else PartyClient takes. */
	client?: Partial<Omit<PartyClientOptions, 'role' | 'store' | 'coalesce'>>;
	/** For tests: load fixtures even outside a fixture build. */
	fixtures?: boolean;
}

let current: PartyClient | null = null;

/** `GET /api/admin/session` answers `signedIn: false` with no session; anything else (a network error, a 5xx) is no. */
export async function signedOut(): Promise<boolean> {
	const res = await fetch('/api/admin/session', { cache: 'no-store' });
	if (!res.ok) return false;
	const body = (await res.json().catch(() => null)) as { data?: { signedIn?: boolean } } | null;
	return body?.data?.signedIn === false;
}

/** Opens the channel once per page (AR-18); a second call returns the first. Null when a fixture is shown. */
export async function openAdmin(o: OpenAdminOptions = {}): Promise<PartyClient | null> {
	const store = o.store ?? adminStore;
	store.onExpired = o.onExpired ?? null;
	// An `?at=` with no admin state is the default box, as the prototype's `?at=theo` (A-07's default pair).
	if ((o.fixtures ?? fixturesBuilt) && (o.search?.has('state') || o.search?.has('at'))) {
		const { adminFixture, adminStatesOf } = await import('./fixtures');
		const states = adminStatesOf(o.search);
		if (states.length || o.search.has('at')) {
			store.applySnapshot(adminFixture(states, Date.now(), o.search.get('at') ?? undefined));
			store.fixture = true;
			store.connection = states.includes('expired') ? 'expired' : 'online';
			return null;
		}
	}
	if (current) return current;
	// The page load's server seed (00-shell §7): the shell draws the box at once, and keeps it if the socket never comes.
	if (o.seed && !store.ready) store.applySnapshot(o.seed);
	current = new PartyClient({
		// #5049: a dial closed before it opened asks the door whether the session is gone (the upgrade's 401).
		doorRefused: signedOut,
		...o.client,
		role: 'admin',
		store,
		coalesce: (apply) => createAdminCoalescer(apply)
	});
	// The first write starts S-01's 3 s, so a box that never answers still shows the banner.
	store.connection = 'connecting';
	current.open();
	return current;
}

/** For tests and sign-out: closes the channel, so the next openAdmin dials again. */
export function closeAdmin(): void {
	current?.close();
	current = null;
}
