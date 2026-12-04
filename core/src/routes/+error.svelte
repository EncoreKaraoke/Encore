<script lang="ts">
	// S-02 Error page: any client route's failure but a 404. It reads only `page.status` and `page.url`, and imports no
	// party store, sheet or Now bar, so it still renders when those are what broke (S-02 §4, §8.1).
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { useEncUi } from '$lib/design/ui';
	import MomentShell from '$lib/client/moment/MomentShell.svelte';
	import Button from '$lib/components/ui/button/button.svelte';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';

	// The server inlines this page's styles (hooks.server.ts, `data-error-page`). This lazy import covers an error
	// rendered on the client; it is not static because the client loads this page on every route.
	void import('../error-page.css');
	useEncUi();

	// shortcut: a 404 (S-03, ENC-PROB-203) and /tv and /admin (their own pages, 04 and the admin specs) keep the old
	// page until those ship.
	const old = $derived(page.status === 404 || /^\/(tv|admin)(\/|$)/.test(page.url.pathname));
	// shortcut: with no party store here the page cannot read your place, so only a phone on /join (not joined) drops
	// "Your place in the line is safe"; read `party.myPlace` once a store outlives the failed route (01 §8.1).
	const body = $derived(page.url.pathname.startsWith('/join') ? t.state.error.bodyNoPlace : t.state.error.body);

	$effect(() => {
		if (!old) document.querySelector<HTMLElement>('[data-screen="S-02"] h2')?.focus();
	});

	/** Back to the room REPLACES the broken entry, so it is not one Back away (S-02 §6, QA-11). A full load, not the
	 *  router: whatever broke may be in the client. A modified click keeps the browser's own; with JavaScript off it is
	 *  the plain link. */
	function backToRoom(e: MouseEvent): void {
		if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
		e.preventDefault();
		location.replace(resolve('/'));
	}
</script>

<svelte:head>
	{#if !old}
		<!-- The faces are `optional` (fonts.css): fetched with the page, they make its first paint, as on a warm route. -->
		<link rel="preload" href="/fonts/asap-condensed-700.woff2" as="font" type="font/woff2" crossorigin="anonymous" />
		<link rel="preload" href="/fonts/inter-400.woff2" as="font" type="font/woff2" crossorigin="anonymous" />
	{/if}
</svelte:head>

{#if old}
	<!-- No dock here, so the page carries its own way back: the TV to its stage, anyone else to the Sing tab. The top
		bar is PageHeader's (#1466), its arrow going where the link goes, and the link stays the page's one action. Drawn
		here, not with PageHeader: this component loads on every route, and PageHeader put ~17 KB gz of JS on /tv. -->
	<div class="app-shell" data-error-page>
		<header class="err-head">
			<a class="err-back" href={page.url.pathname.startsWith('/tv') ? resolve('/tv') : resolve('/')} aria-label="Back"
				><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 19-7-7 7-7M19 12H5" /></svg></a
			>
			<h1>{page.status === 404 ? 'Not found' : t.state.error.title}</h1>
		</header>
		<main class="err-body">
			<a href={page.url.pathname.startsWith('/tv') ? resolve('/tv') : resolve('/')}>Back to the room</a>
		</main>
	</div>
{:else}
	{#snippet actions()}
		<!-- `data-sveltekit-reload` keeps the router off this link: `backToRoom` owns the navigation. -->
		<Button variant="primary" size="action" block href={resolve('/')} data-sveltekit-reload onclick={backToRoom}
			><Back />{t.state.backToRoom}</Button
		>
	{/snippet}
	<div class="room" data-error-page>
		<MomentShell screen="S-02" icon={Alert} tone="err" title={t.state.error.title} text={body} actions={actions} />
	</div>
{/if}

<style>
	/* The night's room, as EncShell draws it (no shell here): the phase's glow over its ground, peak when cold. */
	.room {
		min-height: 100dvh;
		background:
			radial-gradient(ellipse 90% 45% at 80% -8%, var(--enc-phase-room-glow) 0, transparent 70%), var(--enc-phase-bg);
		color: var(--enc-color-text-primary);
	}
</style>
