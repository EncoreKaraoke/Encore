<!-- The new screens' Toaster (02 C9, C-TST-01, S-05 §3): one at a time, 5 s. In (client) it sits above the dock, or
  above the drawer's top edge while the drawer is open; in (moment) at the top, clear of the thumb zone. It loads the
  one toaster chunk (sonner's own Toaster, `SonnerToaster`, not the old wrapper in it) by URL as the phone layout does,
  so no first load ships svelte-sonner (toast-lazy.test.ts): fetched a second after the page settles, mounted only when
  $lib/ui/toast says a toast is wanted. Never on /tv (AR-06). -->
<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { page } from '$app/state';
	import type { SonnerToaster as ToasterComponent } from '$lib/components/ui/sonner';
	import { durations } from '$lib/design/tokens';
	import { whenToastNeeded } from '$lib/ui/toast';
	import toasterUrl from 'virtual:enc-toaster-url';
	import { toasterPlace, type ToasterPlace } from './place';
	import { dismiss, liveToast } from './toast';
	import EncToast from './EncToast.svelte';
	import { heldSheets } from '../sheet/back-hold';
	import { layout } from '$lib/client/layout.svelte';

	let { at = 'dock' }: { at?: 'dock' | 'top' } = $props();

	// A sheet is up when it is on a history entry (`page.state.sheet`) or is a confirm or event sheet with none (AR-34).
	const now = $derived(
		toasterPlace(at, !!page.state.drawer, layout.size === 'wide', !!page.state.sheet || heldSheets.open)
	);
	// A toast keeps the place it was shown in until it goes, so a sheet closing under it doesn't move it (#2793).
	let held = $state<ToasterPlace | null>(null);
	$effect.pre(() => {
		const id = liveToast.id;
		held = id ? untrack(() => now) : null;
	});
	const place = $derived(held ?? now);

	let Toaster = $state<typeof ToasterComponent>();
	// The chunk didn't come (offline before the prefetch, no service worker yet): the live toast is drawn here instead,
	// for its own life, so "Saved on this phone" still shows. A load that works later hands it to sonner.
	let failed = $state(false);
	const bare = $derived(Toaster ? null : failed ? liveToast.current : null);
	$effect(() => {
		const t = bare;
		if (!t) return;
		const timer = setTimeout(() => dismiss(t.id), t.durationMs);
		return () => clearTimeout(timer);
	});
	onMount(() => {
		let attempt = 0;
		let loading = false;
		// A failed import() stays failed for its URL, so the next toast asks for a new one.
		const load = () => {
			if (Toaster || loading) return;
			loading = true;
			const url = attempt++ ? `${toasterUrl}?retry=${attempt}` : toasterUrl;
			import(/* @vite-ignore */ url).then(
				(m: { SonnerToaster: typeof ToasterComponent }) => void (Toaster = m.SonnerToaster),
				() => void ((loading = false), (failed = true))
			);
		};
		// Fetched, not mounted, once the page settles, as the phone layout does (#1446): the toaster's chunks are then in
		// the page before a lazy sheet that shares one of them can fail, so its failure toast still shows (#2644).
		const prefetch = setTimeout(() => import(/* @vite-ignore */ toasterUrl).catch(() => {}), 1e3);
		// A toast asked for while the chunk failed is held until the toaster mounts, so coming back online tries again too.
		let wanted = false;
		const stop = whenToastNeeded(() => ((wanted = true), load()));
		const online = () => wanted && load();
		window.addEventListener('online', online);
		return () => {
			clearTimeout(prefetch);
			stop();
			window.removeEventListener('online', online);
		};
	});

	/** As sonner's parts mount: each toast is read, not focused, so its item leaves the Tab order (`tabindex=0` there;
	 *  an Undo inside stays its own stop); and the item is the toast's one live region, so sonner's list, a polite
	 *  region around it, is quietened (#4704 review: one region per toast). */
	function untab(node: HTMLElement) {
		const off = () => {
			node.querySelectorAll('[data-sonner-toast][tabindex="0"]').forEach((li) => li.setAttribute('tabindex', '-1'));
			node.querySelectorAll('section[aria-live]').forEach((s) => s.removeAttribute('aria-live'));
		};
		const mo = new MutationObserver(off);
		mo.observe(node, { childList: true, subtree: true });
		off();
		return { destroy: () => mo.disconnect() };
	}
</script>

<!-- One live region per toast (#4704 review): sonner's item once its chunk is in. Before that this wrapper is it, for the
  toast drawn bare (offline on a first visit), and it is in the page from boot so that toast lands in a region already
  there. Read off Chromium's AX tree: the toast's text then has exactly one live root above it. -->
<div data-region="toast-live" aria-live={Toaster ? undefined : 'polite'}>
	{#if Toaster}
		<div
			class="enc-toaster"
			data-at={at}
			style:--enc-toast-w={place.width}
			style:--enc-toast-room={place.room}
			use:untab
		>
			<!-- Both offsets: under 600 px sonner reads `mobileOffset`, which would put the toast on the dock. -->
			<Toaster
				theme="dark"
				visibleToasts={1}
				duration={durations.toast}
				position={place.position}
				offset={place.offset}
				mobileOffset={place.offset}
				toastOptions={{ unstyled: true }}
			/>
		</div>
	{:else if bare}
		<!-- shortcut: no sonner slide or swipe here, only the toast itself; it's for a first visit offline. -->
		{#key bare.id}
			<div
				class="enc-toaster bare"
				data-at={at}
				data-position={place.position}
				style:top={place.offset.top}
				style:bottom={place.offset.bottom}
				style:left={place.offset.left}
				style:right={place.offset.right}
				style:width={place.width}
			>
				<EncToast id={bare.id} content={bare.content} />
			</div>
		{/key}
	{/if}
</div>

<style>
	/* An open sheet makes the page under it inert to taps (pointer-events on body); the toast's Undo stays tappable. */
	.enc-toaster :global([data-sonner-toast][data-front='true'][data-removed='false']) {
		pointer-events: auto;
	}
	/* A toast a newer one replaces (one at a time) leaves on sonner's own 500 ms slide, past the phone's 400 ms motion
	   ceiling (tenet 3, CLAIM 14): it leaves on the toast's own in-time instead. */
	.enc-toaster
		:global(
			[data-sonner-toast][data-removed='true'][data-front='false'][data-swipe-out='false'][data-expanded='false']
		) {
		transition:
			transform var(--enc-motion-duration-ui),
			opacity 200ms;
	}
	/* Over the dock, sonner slides a toast in from its own height below and out the same way, across the pill's top
	   edge: it comes and goes by a short rise instead, inside the gap above the pill. */
	.enc-toaster :global([data-sonner-toast][data-y-position='bottom'][data-mounted='false']),
	.enc-toaster :global([data-sonner-toast][data-y-position='bottom'][data-removed='true'][data-swipe-out='false']) {
		--y: translateY(var(--enc-space-sm));
	}
	.bare {
		position: fixed;
		z-index: 999999999;
		margin-inline: auto;
		max-width: calc(var(--enc-size-phone) * 1.3);
		pointer-events: auto;
	}
	.bare[data-position='bottom-left'] {
		margin-left: 0;
	}
	/* S-05 §3: the tablet's toast is centred, 1.3 phone columns wide (less the gutters); the phone's spans the gutters.
	   The toast takes the toaster's whole width, where sonner leaves an unstyled toast as wide as its words. */
	@media (min-width: 37.5em) {
		.enc-toaster :global([data-sonner-toaster]) {
			width: min(100% - 2 * var(--enc-space-sm), var(--enc-size-phone) * 1.3);
		}
		/* Wide (place.ts): the toaster takes the page column's width. */
		.enc-toaster :global([data-sonner-toaster][data-x-position='left']) {
			width: var(--enc-toast-w);
		}
		.enc-toaster :global([data-sonner-toaster] [data-sonner-toast]) {
			left: 0;
			right: 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.enc-toaster :global([data-sonner-toast]),
		.enc-toaster :global(.enc-toast) {
			animation: none !important;
			transition: none !important;
		}
	}
	:global(html[data-motion='reduce']) .enc-toaster :global([data-sonner-toast]),
	:global(html[data-motion='reduce']) .enc-toaster :global(.enc-toast) {
		animation: none !important;
		transition: none !important;
	}
</style>
