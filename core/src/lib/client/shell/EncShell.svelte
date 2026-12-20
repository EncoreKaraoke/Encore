<!-- What both phone route groups put around a new screen (01 §3, AR-09, DS-13): the Encore component set, the phone
  faces (each layout imports phone.css itself, the surface rule), the page's one PartyClient, the S-01 connection banner's slot, and the Toaster (S-05). The
  night's phase rides on <html> (AR-40), so the tokens follow it and phase.css fades them. -->
<script module lang="ts">
	// vite.config.ts `define`: true in dev and fixture builds only.
	declare const __ENCORE_FIXTURES__: boolean | undefined;
</script>

<script lang="ts">
	import { onMount, untrack, type Snippet } from 'svelte';
	import type { Phase } from '$lib/party/phone-view';
	import { nextShownPhase } from './phase';
	import type { PartyClient } from '$lib/party/client';
	import FontPreload from '$lib/design/FontPreload.svelte';
	import EncToaster from '$lib/components/enc/toast/EncToaster.svelte';
	import { KIT_WORDS } from '$lib/copy/kit';
	import { setKitWords } from '$lib/components/enc/kit-words';
	import ConnectionBanner from '$lib/client/state/ConnectionBanner.svelte';
	import StatusLine from '$lib/components/enc/StatusLine.svelte';
	import ShamePopup from '$lib/client/shame/ShamePopup.svelte';
	import { shamePopup } from '$lib/client/shame/shame.svelte';
	import { isTrouble, useConnectionBanner } from '$lib/client/state/useConnectionBanner.svelte';
	import { setScreenBanner } from './screen-banner';
	import { screenOwnsBanner, waking } from './own-banner';
	import { page } from '$app/state';
	import { party } from '$lib/party/store.svelte';
	import { offlineNow } from '$lib/party/connection-banner.svelte';
	import { setRoomStatus } from '$lib/components/enc/room-status';
	import { connectParty } from './session';
	import { useBuzz } from '$lib/client/turn/buzz.svelte';
	import { useDeckBump } from '$lib/client/turn/deck-bump.svelte';
	import { useSheetHost } from './history.svelte';
	import { useNightEnded } from '$lib/client/moment/night-ended.svelte';
	import { usePhasePrompt } from '$lib/client/room/phase-prompt.svelte';
	import { screenTitle } from './screen-title';
	import { t } from '$lib/copy';

	// S-05 §3: (client)'s toast sits above the dock, (moment)'s at the top.
	let { toaster, children }: { toaster: 'dock' | 'top'; children: Snippet } = $props();
	// SC 2.4.2: the screen's own title, which the route announcer reads on each move (#4686). While the box is starting,
	// S-09 is in the page's place, so it is S-09's, not the route's ("Discover" under "The box is starting").
	const title = $derived(waking() ? t.state.waking.title : screenTitle(page.route.id));

	// #5852: the shared parts below (sheets, toasts, loading, settings rows) read the room from here, not from the store,
	// and the kit's own words.
	setKitWords(KIT_WORDS);
	setRoomStatus({
		get connection() {
			return party.connection;
		},
		get offline() {
			return offlineNow(party.connection);
		},
		get onStage() {
			return party.now?.turnId ?? null;
		},
		get isHost() {
			return !!party.me?.isHost;
		},
		get joined() {
			return !!party.me;
		},
		nameOf: (pid) => party.people.get(pid)?.firstName
	});
	// AR-34: Back closes an open confirm or event sheet in place, on every screen of both groups.
	useSheetHost();
	// The buzz lives outside the page, so it fires wherever you are (01 §6.3, OD-10).
	useBuzz();
	// Proposal 14: losing On deck to someone else is said once, on any screen.
	useDeckBump();
	// S-07: the night's end takes every phone to /ended, wherever it is.
	useNightEnded();
	// H-08: the phase prompt, on the one phone asked, on any screen but the moments.
	usePhasePrompt();
	// 01 §7.1: a fixture build's `?offline=1` holds the page offline, already past S-01's 3 s.
	const fixture = typeof __ENCORE_FIXTURES__ !== 'undefined' && __ENCORE_FIXTURES__;
	const held = fixture && page.url.searchParams.get('offline') === '1';
	// #3586: a fixture's `?clock=` built the room at the page's own pinned clock, so the phone keeps it.
	const keepClock = fixture && page.url.searchParams.has('clock');
	// Not closed on unmount: the other group's layout takes the same client over (AR-09).
	let client = $state<PartyClient | null>(null);
	onMount(() => {
		client = connectParty(held, keepClock);
	});
	// S-09: a box still starting redials on its own; only a phone really offline shows S-01 then (S-09-AT-09, AT-14).
	// #5205: back is once the screen has caught up, not when the socket opens.
	const banner = useConnectionBanner(
		() => (waking() ? party.connection === 'offline' : isTrouble(party.connection) || party.catchingUp),
		held
	);

	// S-01 §3: a screen that places the banner under its own title row renders this one (screen-banner.ts).
	setScreenBanner(bannerPlate, screenOwnsBanner);

	// AR-40: the room's phase, held on the singer's own phone until the song ends. Left on <html> when the shell
	// unmounts, so the other group's shell takes it over.
	const singing = $derived(
		!!party.me && !!party.now && [party.now.singer.singerId, party.now.partner?.singerId].includes(party.me.singerId)
	);
	let shown = $state<Phase | null>(null);
	$effect(() => {
		const next = nextShownPhase(
			untrack(() => shown),
			party.room?.phase ?? 'peak',
			singing
		);
		untrack(() => {
			shown = next;
			document.documentElement.dataset.phase = next;
		});
	});
</script>

<FontPreload />

<svelte:head>
	{#if title}<title>{title}</title>{/if}
</svelte:head>

{#snippet bannerPlate()}
	<ConnectionBanner connection={party.connection} showFor={banner.showFor} onretry={() => client?.reconnectNow()} />
{/snippet}

<div class="enc-root">
	<!-- The slot above the page, for the routes that don't draw the banner in their own column (OWN_BANNER,
	  ScreenBanner) and while S-09 takes the page's place. -->
	{#if !screenOwnsBanner()}
		<div data-region="banner">{@render bannerPlate()}</div>
	{/if}
	{@render children()}
	<!-- S-01's words, read from a region in the page from boot (#5253): the plate comes and goes, in either slot. -->
	<StatusLine
		region="conn-status"
		text={banner.showFor === 'offline' ? t.state.conn.chip : banner.showFor === 'back' ? t.state.conn.connected : ''}
	/>
	<EncToaster at={toaster} />
	<!-- G-06 §12: a refused Add opens it from any screen, so it lives with the shell, mounted only while open. -->
	{#if shamePopup.open}<ShamePopup />{/if}
</div>

<style>
	/* The phase's room glow over its solid ground, as the prototype's `.screen`; phase.css fades both. */
	.enc-root {
		min-height: 100dvh;
		background:
			radial-gradient(ellipse 90% 45% at 80% -8%, var(--enc-phase-room-glow) 0, transparent 70%), var(--enc-phase-bg);
		color: var(--enc-color-text-primary);
	}
	/* #1607 on the new screens: a trackpad's rubber-band showed a band of canvas above the page. The root and body
	   take the phase ground, and a fine pointer gets no bounce; a touch phone keeps its own and pull-to-refresh. */
	:global(html:has(.enc-root)),
	:global(html:has(.enc-root) body) {
		background: var(--enc-phase-bg);
	}
	@media (pointer: fine) {
		:global(html:has(.enc-root)),
		:global(html:has(.enc-root) body) {
			overscroll-behavior-y: none;
		}
	}
	/* S-01 §3: the plate takes the column's width, inside the page's gutter; nothing when it isn't shown. */
	[data-region='banner']:not(:empty) {
		max-width: var(--enc-size-phone);
		margin-inline: auto;
		/* The prototype's column inset: `xs` above, `base` at the sides. */
		padding: var(--enc-space-xs) var(--enc-space-base) 0;
	}
</style>
