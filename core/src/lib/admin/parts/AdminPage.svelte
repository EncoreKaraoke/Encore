<!-- 00-shell §6 AdminPage (ADM-SH-09): the page column and its head. The h1 takes focus on every route change (no
  scroll) and the window goes to the top; the document title is "{title} · Server admin · Encore". `songsSwitch` is
  the phone's Library · Processing switcher (A-11 §3), gone on the laptop, where the nav does that job. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy/en-admin';
	import { isNavRow } from '$lib/admin/shell/nav';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';

	interface AdminPageProps {
		title: string;
		sub?: string;
		/** The sub shows at ≥ 60em only (A-06: on the phone At a glance and the pill already say it, R2-19). */
		subWide?: boolean;
		back?: { href: string; label: string } | null;
		/** Tables and charts take the whole pane; the rest keep the reading column. */
		wide?: boolean;
		headExtra?: Snippet;
		songsSwitch?: 'library' | 'metrics';
		/** None for a page that is its head alone (A-18's deleted account). */
		children?: Snippet;
	}
	let {
		title,
		sub,
		subWide = false,
		back = null,
		wide = false,
		headExtra,
		songsSwitch,
		children
	}: AdminPageProps = $props();

	const SONGS = [
		{ id: 'library', href: resolve('/admin/[...rest]', { rest: 'library' }) },
		{ id: 'metrics', href: resolve('/admin/metrics') }
	] as const;

	// The shell's nav draws a nav row's page, so a back link there would repeat it.
	const up = $derived(isNavRow(page.url.pathname));

	let h1 = $state<HTMLElement>();
	$effect(() => {
		void page.url.pathname;
		h1?.focus({ preventScroll: true });
		window.scrollTo({ top: 0 });
	});
</script>

<svelte:head><title>{t.admin.shell.docTitle(title)}</title></svelte:head>

<section class="page" class:wide={wide} data-region="admin-page">
	<!-- The prototype's `.phead`: the switch, the way back, the title row and the sub sit close together, apart from the
	  page's own blocks. -->
	<header class="phead">
		{#if songsSwitch}
			<nav class="switch" aria-label={t.admin.parts.songsSwitch.label}>
				{#each SONGS as s (s.id)}
					<a href={s.href} aria-current={s.id === songsSwitch ? 'page' : undefined}>
						{#if s.id === songsSwitch}<Check aria-hidden="true" />{/if}{t.admin.parts.songsSwitch[s.id]}
					</a>
				{/each}
			</nav>
		{/if}
		{#if back}
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the screen passes a resolved href -->
			<a class="back" class:up={up} href={back.href}><Back aria-hidden="true" />{back.label}</a>
		{/if}
		<div class="head">
			<h1 bind:this={h1} tabindex="-1" class:quiet={Boolean(songsSwitch)}>{title}</h1>
			{#if headExtra}<div class="extra">{@render headExtra()}</div>{/if}
		</div>
		{#if sub}<p class="sub" class:wide-only={subWide}>{sub}</p>{/if}
	</header>
	{@render children?.()}
</section>

<style>
	/* The prototype's `.page` and `.phead` (admin.css): blocks xl apart, the head's parts 2xs apart. */
	.page {
		display: grid;
		gap: var(--enc-space-xl);
		align-content: start;
		inline-size: 100%;
		/* ≤ 897 px: the admin's reading column (A-07 §3). */
		max-inline-size: calc(var(--enc-size-phone) * 2.3);
		min-width: 0;
	}
	.page.wide {
		max-inline-size: none;
	}
	.phead {
		display: grid;
		gap: var(--enc-space-2xs);
		min-width: 0;
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-sm);
	}
	h1 {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		/* The prototype's admin h1: phone.title (24 px, not 00-shell's 35 px) in black (EncoreUI-Assets#19, conductor ruling). */
		font-size: var(--enc-font-size-phone-title);
		font-weight: var(--enc-font-weight-black);
		font-stretch: condensed;
		letter-spacing: var(--enc-font-tracking-display);
		line-height: var(--enc-font-line-height-tight);
		text-wrap: balance;
		color: var(--enc-color-text-primary);
		overflow-wrap: anywhere;
	}
	h1:focus {
		outline: none;
	}
	/* The prototype's `.phead .row`: each extra wraps on its own beside the title, not as one block. */
	.extra {
		display: contents;
	}
	/* The prototype's every `p`: a reading measure, so a long sub (A-13's) wraps as it does there. */
	.sub {
		max-width: var(--enc-size-measure);
		margin: 0;
		font-size: var(--enc-font-size-phone-body);
		color: var(--enc-color-text-secondary);
	}
	/* The prototype's `.back` (admin.css): a quiet colour, its icon 2xs from the word. */
	.back {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-2xs);
		justify-self: start;
		min-block-size: var(--enc-size-tap-min);
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-semibold);
		text-decoration: none;
	}
	.back :global(svg) {
		inline-size: var(--enc-size-icon-sm);
		block-size: var(--enc-size-icon-sm);
	}
	/* 00-shell §2 (admin.css `.seg.subnav`): a segmented control of two links, the whole column wide. */
	.switch {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--enc-space-3xs);
		margin-block-end: var(--enc-space-2xs);
		padding: var(--enc-space-3xs);
		border-radius: var(--enc-radius-pill);
		background: var(--enc-color-surface-base);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.switch a {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--enc-space-3xs);
		min-block-size: var(--enc-size-tap);
		border-radius: var(--enc-radius-pill);
		color: var(--enc-color-text-secondary);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-label);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		text-decoration: none;
	}
	.switch a[aria-current='page'] {
		--enc-glow-color: var(--enc-color-accent-late);
		background: var(--enc-color-accent-late);
		color: var(--enc-color-text-on-neon);
		box-shadow: var(--enc-glow-press);
	}
	.switch :global(svg) {
		inline-size: var(--enc-size-icon-xs);
		block-size: var(--enc-size-icon-xs);
	}
	/* The laptop's nav already holds Library and Processing metrics (A-11 §3: "no switcher"), and a nav row's own page
	   (Model profile's "‹ Workers"); a page under a row keeps its back link. */
	@media (width < 60em) {
		.sub.wide-only {
			display: none;
		}
		/* #4202: the switch above already names the page, so its h1 is for readers and focus only. */
		h1.quiet {
			position: absolute;
			inline-size: 1px;
			block-size: 1px;
			overflow: hidden;
			clip-path: inset(50%);
			white-space: nowrap;
		}
	}
	@media (width >= 60em) {
		.switch,
		.back.up {
			display: none;
		}
	}
</style>
