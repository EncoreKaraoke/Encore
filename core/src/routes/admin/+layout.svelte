<script lang="ts">
	import '../../screens.css';
	import { setContext, untrack } from 'svelte';
	import { browser } from '$app/environment';
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { LINK_KEY, oneShot, takeLinkKey } from '$lib/admin/link-key';
	import { sessionLost } from '$lib/admin/api';
	import { closeAdmin, openAdmin } from '$lib/admin/channel';
	import { adminStore } from '$lib/admin/store.svelte';
	import { setSaidElsewhere } from '$lib/components/enc/said-elsewhere';
	import ConnectionBanner from '$lib/admin/parts/ConnectionBanner.svelte';
	import StatusLine from '$lib/components/enc/StatusLine.svelte';
	import { t } from '$lib/copy/en-admin';
	import AdminShell from '$lib/admin/shell/AdminShell.svelte';
	import { isAdminDoor } from '$lib/admin/next';
	import { SEP } from '$lib/copy/sep';
	import { Button } from '$lib/components/ui/button';

	let { data, children } = $props();

	// ADM-SH-14: the first admin script to run, at component init, so the log link's key leaves the address bar before
	// any request this page makes. Signed in it is dropped and nothing is sent; signed out A-04 takes it once.
	const linkKey = browser ? takeLinkKey(location, history) : null;
	setContext(LINK_KEY, oneShot(untrack(() => data.admin.signedIn) ? null : linkKey));
	// ADM-SH-21's banner says "Reconnecting…": controls keep that reason as their description, not a line each (#4897).
	setSaidElsewhere(() => adminStore.offReason);

	// ADM-SH-07/18: the admin channel, signed in only (a refused socket would read as "offline" on sign-in). A 4401
	// close goes back through sign-in (ADM-SH-13).
	// The doors open no socket and get the top bar only: A-04 always (its guest panel shows signed in too, §7), A-05
	// signed out; signed in, A-05 is a page of the shell under More (A-05 §3).
	const door = $derived(isAdminDoor(page.url.pathname) && !(data.admin.signedIn && page.url.pathname === '/admin/key'));
	const live = $derived(data.admin.signedIn && !door);
	// The stall's Try again bumps it: the channel dials again with a fresh seed, and the page keeps what was typed.
	let dial = $state(0);
	$effect(() => {
		if (!live) return;
		void dial;
		const here = () => `${page.url.pathname}${page.url.search}`;
		// Untracked: openAdmin reads and writes the store's `connection` before its first await, which would make each
		// connection change rerun this effect, close the socket and dial again.
		untrack(
			() =>
				void openAdmin({
					search: page.url.searchParams,
					seed: data.admin.seed,
					// The href is `/admin/sign-in?expired=1&next=…`, built by `expiredSignInHref` from this same-origin page.
					// eslint-disable-next-line svelte/no-navigation-without-resolve
					onExpired: () => sessionLost(here(), null, (href) => void goto(href, { replaceState: true }))
				})
		);
		return closeAdmin;
	});

	// A-07 §5 (#5287): no seed and no first snapshot by now, on a live socket, so the pages that wait on it say so.
	const STALL_MS = 10_000;
	let stalled = $state(false);
	$effect(() => {
		stalled = false;
		void dial;
		if (!live || adminStore.ready) return;
		const timer = setTimeout(() => (stalled = true), STALL_MS);
		return () => clearTimeout(timer);
	});
	// A refetch that fails still redials, and the next stall shows the line again (the #5326 review).
	const retry = async () => {
		try {
			await invalidateAll();
		} catch {
			// Said by the stall's line, not thrown out of the click.
		} finally {
			dial++;
		}
	};
</script>

<!-- 00-shell §2: the two shells around every signed-in admin page, full width; the doors get the top bar only. -->
<AdminShell door={door}>
	{#if live}<ConnectionBanner />{/if}
	{#if live && stalled && !adminStore.ready && !adminStore.offReason}
		<p role="alert">
			{t.admin.common.loadFailed}{SEP}<Button variant="quiet" size="mini" onclick={retry}>{t.admin.common.retry}</Button
			>
		</p>
	{/if}
	{@render children()}
</AdminShell>
<!-- ADM-SH-21's words, read from a region in the page from boot (#5253); the plate above shows them. -->
<StatusLine
	region="admin-conn-status"
	text={!live
		? ''
		: adminStore.banner === 'offline'
			? `${t.admin.conn.title} ${t.admin.conn.line}`
			: adminStore.banner === 'back'
				? t.admin.conn.back
				: ''}
/>
