// #5463: the TV page's one socket (PartyClient, `role=tv`, TV-46/TV-47), out of TvApp. It dials this page's own
// origin, times the page against core's clock on each open (#2771), asks the room for whole again when the page is back
// in view (TV-43, TVS-34), and hands the frames TvApp acts on to its hooks.
import { openParty, type PartyClient, type PartySocket } from '$lib/party/client';
import { createCoalescer } from '$lib/party/coalesce';
import { tvScreenId } from './screen-id';
import { reloadFor } from './reload-order';
import { probe, watchSocket } from './debug';
import { pauseWhileHidden } from './lifecycle';
import { serverClock } from './server-clock.svelte';
import { link } from './link.svelte';
import { tvFrame } from './tv-frame';
import type { TvStore } from './tv-store.svelte';
import type { Relayed } from './stage/followClock';

export interface TvSocketOptions {
	store: TvStore;
	/** Live updates a second (the coalescer's rate). */
	uiHz: number;
	/** GAPS G-11: a fixture build's `?offline=1` holds the link offline (#5270). */
	holdOffline: boolean;
	onBuild: (build: string) => void;
	/** Each open, once the clock's ping has started: #4629's re-send of the song on stage. */
	onOpen: () => void;
	onChime: () => void;
	onClock: (r: Relayed) => void;
}

export interface TvSocket {
	readonly client: PartyClient;
	close(): void;
}

export function openTvSocket(o: TvSocketOptions): TvSocket {
	let stopPing: (() => void) | undefined;
	const client: PartyClient = openParty({
		role: 'tv',
		store: link,
		holdOffline: o.holdOffline,
		tv: o.store,
		// TV-46: this page's own origin, never a configured one.
		connect: (path) =>
			watchSocket(new WebSocket(`${location.origin.replace(/^http/, 'ws')}${path}`)) as unknown as PartySocket,
		coalesce: (apply) => createCoalescer(1000 / o.uiHz, apply, { leading: true }),
		screenId: (fresh) => tvScreenId(undefined, fresh),
		onBuild: o.onBuild,
		// #2771: each open times this page against core's clock again (a burst, then every 30 s).
		onOpen: () => {
			probe.opens++;
			stopPing = serverClock.start((e) => client.send(e));
			o.onOpen();
		},
		onFrame: (f) =>
			tvFrame(f, {
				onChime: o.onChime,
				onClock: o.onClock,
				// Done at most once, so it can't loop (#5268).
				onReload: (order) => void (reloadFor(order, () => sessionStorage) && location.reload()),
				onPong: (t0, wallAt, serverAt) => serverClock.pong(t0, wallAt, serverAt),
				now: () => Date.now()
			})
	});
	// TV-43: back from hidden, the room is asked for whole again (TVS-34).
	const unwire = pauseWhileHidden({ resync: () => client.resync() });
	return {
		client,
		close() {
			unwire();
			stopPing?.();
			client.close();
		}
	};
}
