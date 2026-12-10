<!-- 00-shell §2: the admin's two shells on one URL set, switched by CSS at 60em, so crossing it keeps the route, the
  scroll and an open sheet (ADM-SH-03). ≥ 60em: top bar, left nav, detail pane. < 60em: top bar, page, and the dock
  (status pill over four tabs) that publishes --dock-h and hides while a field has focus (ADM-SH-08). The doors (A-04,
  A-05) are `door`: the top bar only. It hosts the admin's toasts (ADM-SH-23). -->
<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import { afterNavigate, pushState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import SessionLock from './SessionLock.svelte';
	import { t } from '$lib/copy/en-admin';
	import { adminStore } from '../store.svelte';
	import { badgesOf, dotsOf, inputOf, pulse } from '../pulse';
	import { rowOf, tabOf } from './nav';
	import AdminNav from './AdminNav.svelte';
	import AdminTabBar from './AdminTabBar.svelte';
	import StatusPill from './StatusPill.svelte';
	import BoxDrawer from './BoxDrawer.svelte';
	import EncToaster from '$lib/components/enc/toast/EncToaster.svelte';

	/** `door`: A-04 and A-05, the top bar (no "Signed in until") over the page; no nav, no dock (ADM-SH-08). */
	let { door = false, children }: { door?: boolean; children: Snippet } = $props();
	const s = t.admin.shell;

	const input = $derived(inputOf(adminStore));
	const p = $derived(pulse(input));
	// #4731: an error page belongs to no tab or row, so the dock and nav mark none current.
	const tab = $derived(page.error ? null : tabOf(page.url.pathname));
	const row = $derived(page.error ? null : rowOf(page.url.pathname));
	const until = $derived(
		adminStore.session
			? new Date(adminStore.session.until).toLocaleDateString(undefined, { dateStyle: 'medium' })
			: null
	);

	const drawerOpen = $derived(page.state.sheet === 'box');
	// AR-32: a shallow entry, so Back closes it.
	const openDrawer = () => pushState('', { ...page.state, sheet: 'box' });
	const closeDrawer = () => drawerOpen && history.back();

	// ADM-SH-09: each route change starts at the top with focus on its heading, without scrolling to it.
	afterNavigate(({ type }) => {
		if (type === 'enter') return;
		scrollTo(0, 0);
		const h1 = document.querySelector<HTMLElement>('[data-region="admin-main"] h1');
		if (!h1) return;
		h1.tabIndex = -1;
		h1.focus({ preventScroll: true });
	});

	// ADM-SH-08: a text field with focus (an on-screen keyboard is likely) takes the dock away.
	let dock: HTMLElement | undefined = $state();
	let typing = $state(false);
	const isField = (el: EventTarget | null) =>
		el instanceof HTMLTextAreaElement ||
		(el instanceof HTMLInputElement && !['range', 'checkbox', 'radio'].includes(el.type));
	$effect(() => {
		// A tap that takes focus off a field (Save above the keyboard) keeps the dock away until the tap ends, so what was
		// tapped doesn't move under it before its click lands.
		let pressed = false;
		let held = false;
		// Untracked: focusin can fire inside an effect that focuses something, which must not come to depend on `typing`.
		const set = (el: EventTarget | null) => {
			if (pressed && !isField(el) && untrack(() => typing)) held = true;
			else typing = isField(el);
		};
		const onIn = (e: FocusEvent) => set(e.target);
		// A focused element a render removes (a link that navigates, a button whose block closes) fires focusout inside
		// that render, where a state write throws (state_unsafe_mutation), so the write waits a microtask.
		const onOut = (e: FocusEvent) => {
			const next = e.relatedTarget;
			queueMicrotask(() => set(next));
		};
		const onDown = () => (pressed = true);
		// After the click: a timeout runs once the press's click has been dispatched.
		const onUp = () => {
			pressed = false;
			if (!held) return;
			held = false;
			setTimeout(() => (typing = isField(document.activeElement)));
		};
		typing = isField(document.activeElement);
		document.addEventListener('focusin', onIn);
		document.addEventListener('focusout', onOut);
		document.addEventListener('pointerdown', onDown, true);
		document.addEventListener('pointerup', onUp, true);
		document.addEventListener('pointercancel', onUp, true);
		return () => {
			document.removeEventListener('focusin', onIn);
			document.removeEventListener('focusout', onOut);
			document.removeEventListener('pointerdown', onDown, true);
			document.removeEventListener('pointerup', onUp, true);
			document.removeEventListener('pointercancel', onUp, true);
		};
	});
	// One ResizeObserver writes the dock's height in rem: 0 while it's hidden, and at ≥ 60em, where it isn't shown.
	$effect(() => {
		if (!dock) return;
		const el = dock;
		const hidden = typing;
		const root = document.documentElement;
		const publish = () => {
			const rem = parseFloat(getComputedStyle(root).fontSize) || 16;
			const h = hidden ? 0 : el.getBoundingClientRect().height / rem;
			root.style.setProperty('--dock-h', `${Number(h.toFixed(3))}rem`);
		};
		const ro = new ResizeObserver(publish);
		ro.observe(el);
		publish();
		return () => {
			ro.disconnect();
			root.style.removeProperty('--dock-h');
		};
	});
</script>

<div class="shell" data-region="admin-shell">
	<header class="top">
		<a class="brand" href={resolve('/admin')}>
			<span class="plate">{s.brand}</span><span class="word lap">{s.serverAdmin}</span><span class="word phx"
				>{s.admin}</span
			>
		</a>
		<!-- The lock is named as A-20, where the full line stays. -->
		{#if until && !door}<span class="who lap"><SessionLock label={s.rows.access} text={s.signedInUntil(until)} /></span
			>{/if}
		<a class="party" href={resolve('/')} aria-label={s.backToParty}>
			<Back aria-hidden="true" /><span class="lap">{s.backToParty}</span><span class="phx">{s.party}</span>
		</a>
	</header>

	{#if door}
		<!-- The page's own column and inset, as the shell's: A-04 centres its card inside it, A-05 reads from its top. -->
		<main class="main" data-region="admin-main">{@render children()}</main>
	{:else}
		<div class="layout">
			<div class="side"><AdminNav current={row} badges={badgesOf(input, p)} /></div>
			<main class="main" data-region="admin-main">{@render children()}</main>
		</div>

		<div class="dock" class:kb={typing} bind:this={dock} data-region="admin-dock" data-keyboard={typing || undefined}>
			<StatusPill pulse={p} compact={tab === 'status'} onopen={openDrawer} />
			<AdminTabBar current={tab} dots={dotsOf(input, p)} />
		</div>

		<BoxDrawer open={drawerOpen} pulse={p} onclose={closeDrawer} />
	{/if}
	<EncToaster />
</div>

<style>
	.top {
		position: sticky;
		top: 0;
		z-index: 20;
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		min-height: var(--enc-size-row);
		padding: var(--enc-space-2xs) var(--enc-space-base);
		border-bottom: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		background: var(--enc-color-surface-bar);
	}
	.brand {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-xs);
		min-height: var(--enc-size-tap-min);
		color: var(--enc-color-text-primary);
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-black);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-label);
		text-decoration: none;
		min-width: 0;
	}
	/* The prototype's sign plate (admin.css .plate, .brand .plate): the phase's tube and glow on the backplate. */
	.plate {
		position: relative;
		isolation: isolate;
		flex: none;
		padding: var(--enc-space-3xs) var(--enc-space-xs);
		border: var(--enc-border-tube) solid var(--enc-phase-accent);
		border-radius: var(--enc-radius-sm);
		background: var(--enc-color-surface-backplate);
		font-size: var(--enc-font-size-phone-min);
		line-height: 1;
		letter-spacing: var(--enc-font-tracking-caps);
		text-transform: uppercase;
	}
	.plate::after {
		content: '';
		position: absolute;
		inset: calc(var(--enc-border-tube) * -1);
		z-index: -1;
		border-radius: inherit;
		--enc-glow-color: var(--enc-phase-accent);
		box-shadow: var(--enc-glow-sign);
		opacity: var(--enc-phase-glow-strength);
	}
	.who {
		display: flex;
		margin-left: auto;
	}
	/* Admin's buttons carry the small icon (admin.css `.btn svg`, after the phone's `.btn svg` at icon size). */
	.shell :global([data-slot='button'] svg),
	.party :global(svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	/* The prototype's `btn btn-quiet btn-sm`: a bordered pill in the sign face. */
	.party {
		display: inline-flex;
		flex: none;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap-min);
		margin-left: auto;
		padding: 0 var(--enc-space-md);
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		border-radius: var(--enc-radius-pill);
		color: var(--enc-color-text-primary);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		line-height: 1.1;
		text-decoration: none;
	}
	.party:hover {
		background: var(--enc-color-surface-pressed);
	}
	/* #3875: only where the lock shows (≥ 60em) does it take the far right's auto margin; under it Party keeps it. */
	@media (width >= 60em) {
		.who + .party {
			margin-left: 0;
		}
	}
	.layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
	}
	.side {
		display: none;
	}
	/* Its block padding as properties, so a page that fills the screen under the bar (A-04's door) takes them off. */
	.main {
		--main-pt: var(--enc-space-lg);
		--main-pb: calc(var(--dock-h, 0rem) + var(--enc-space-xs) + var(--enc-size-tap-min) + var(--enc-space-base));
		min-width: 0;
		padding: var(--main-pt) var(--enc-space-base) var(--main-pb);
	}
	.dock {
		position: fixed;
		inset-inline: 0;
		bottom: 0;
		z-index: 30;
		display: flex;
		flex-direction: column;
		transition:
			opacity var(--enc-motion-duration-ui) var(--enc-motion-easing-out),
			transform var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	/* ADM-SH-08: a field has focus, so the dock slides down and fades on `tap`, and comes back on `ui`. */
	.dock.kb {
		opacity: 0;
		transform: translateY(var(--enc-space-xl));
		visibility: hidden;
		pointer-events: none;
		transition:
			opacity var(--enc-motion-duration-tap) var(--enc-motion-easing-in),
			transform var(--enc-motion-duration-tap) var(--enc-motion-easing-in),
			visibility 0s linear var(--enc-motion-duration-tap);
	}
	.phx {
		display: none;
	}
	@media (width < 60em) {
		.lap {
			display: none;
		}
		.phx {
			display: inline;
		}
	}
	/* R4B-21: at 320 with 130 % text only the brand word drops, so the bar stays one row (the prototype's 22em: 360 keeps
	   it). */
	@media (width < 22.5em) {
		:global(html[data-text='130']) .word {
			display: none;
		}
	}
	@media (width >= 60em) {
		/* The left nav is this shell's rail: the toaster's wide place starts past it (S-05 §3). */
		.shell {
			--enc-rail-w: calc(var(--enc-size-phone) * 0.66);
		}
		.layout {
			grid-template-columns: var(--enc-rail-w) minmax(0, 1fr);
			min-height: calc(100dvh - var(--enc-size-row));
		}
		.side {
			display: block;
		}
		.main {
			--main-pt: var(--enc-space-xl);
			--main-pb: var(--enc-space-4xl);
			padding: var(--main-pt) var(--enc-space-2xl) var(--main-pb);
		}
		.dock {
			display: none;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.dock,
		.dock.kb {
			transition: none;
		}
	}
</style>
