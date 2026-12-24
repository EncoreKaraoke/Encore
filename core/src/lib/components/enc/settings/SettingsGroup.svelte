<!-- C13 SettingsGroup (02 C13): a group header, a section card of rows with hairline dividers, and a footnote. With
  `radiogroup` the card is a radio group (C-SET-07) and the arrow keys move and pick within it. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import InfoPop from '$lib/components/enc/disclosure/InfoPop.svelte';

	interface Props {
		title?: string;
		/** Lean P1: the title gets an (i) that opens this one sentence, between the title and the card. */
		info?: string;
		footnote?: string;
		/** Makes the card a `role="radiogroup"` with this name, for `kind: 'radio'` rows. */
		radiogroup?: string;
		/** Dims every row after the first (A-08's job turned off, admin.css `.off`). */
		dimmed?: boolean;
		/** Drawn at the header's end, after the title (A-08's job switch, R5-100). */
		head?: Snippet;
		/** The title's heading level: 2 on a page whose groups sit right under its h1 (G-17 You). */
		level?: 2 | 3;
		/** ENC-NGSET-002: the next-gen flat rows; the settings pages turn it on as they move (NGSET-003 on). */
		flat?: boolean;
		children: Snippet;
	}
	let { title, info, footnote, radiogroup, dimmed = false, head, level = 3, flat = false, children }: Props = $props();
	const tag = $derived(`h${level}`);

	const STEP: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
	function onkeydown(e: KeyboardEvent) {
		const step = STEP[e.key];
		const card = e.currentTarget as HTMLElement;
		const radios = [...card.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)')];
		const at = radios.indexOf(document.activeElement as HTMLButtonElement);
		if (!step || at < 0) return;
		e.preventDefault();
		const next = radios[(at + step + radios.length) % radios.length]!;
		next.focus();
		next.click();
	}
</script>

<div class="setgrp" class:flat={flat}>
	{#if title && head}<svelte:element this={tag} class="gh tgh"><span>{title}</span>{@render head()}</svelte:element>
	{:else if title && info}<svelte:element this={tag} class="gh"><InfoPop label={title} text={info} /></svelte:element>
	{:else if title}<svelte:element this={tag} class="gh">{title}</svelte:element>{/if}
	{#if radiogroup}
		<!-- svelte-ignore a11y_interactive_supports_focus -->
		<div class="setcard" role="radiogroup" aria-label={radiogroup} onkeydown={onkeydown}>{@render children()}</div>
	{:else}
		<div class="setcard" class:dimmed={dimmed}>{@render children()}</div>
	{/if}
	{#if footnote}<p class="fn">{footnote}</p>{/if}
</div>

<style>
	.setgrp {
		display: grid;
		gap: var(--enc-space-xs);
		min-width: 0;
	}
	.gh {
		margin: var(--enc-space-xs) 0 0;
		padding: 0 var(--enc-space-base);
		font-size: var(--enc-font-size-phone-label);
		color: var(--enc-color-text-secondary);
	}
	/* Drawn as the h3 either way: phone.css tracks h2 tight, h3 not. */
	h2.gh {
		letter-spacing: normal;
	}
	/* The admin tracks its h3 tight as well (screens.css), so there the h2 keeps that tracking. */
	:global([data-region='admin-shell']) h2.gh {
		letter-spacing: var(--enc-font-tracking-display);
	}
	.gh.tgh {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--enc-space-md);
	}
	/* Both prototypes keep every `p` to the reading measure (admin.css, app.css), the footnote too. */
	.fn {
		margin: 0;
		max-width: var(--enc-size-measure);
		padding: 0 var(--enc-space-base);
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.setcard {
		min-width: 0;
		overflow: hidden;
		border-radius: var(--enc-radius-md);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		background: var(--enc-color-surface-base);
	}
	.setcard > :global(* + *) {
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	/* Its text a shade down each, never under 4.5 : 1 on the card (#5155: opacity left the rows at 3.5 : 1), as the rows
	   stay live: rice to smoke (8.3 : 1), smoke to haze (4.9 : 1). The card's edge goes dashed, the inert look of a
	   waiting plate or button, so it reads as off where opacity dimmed its controls too (#5174 review). */
	.setcard.dimmed {
		border-style: dashed;
	}
	/* ENC-NGSET-002 (settings.md Principles 6): flat rows, one rhythm. No card and no row icons; a hairline over each row
	   and under the last; groups are split by space. */
	.setgrp.flat {
		gap: 0;
		margin-block-end: var(--enc-space-lg);
	}
	.flat .setcard {
		overflow: visible;
		border: 0;
		border-radius: 0;
		background: none;
		border-bottom: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.flat .setcard > :global(*) {
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.flat .setcard :global(.si) {
		display: none;
	}
	.flat .gh {
		margin-block-end: var(--enc-space-xs);
	}
	.dimmed > :global(:not(:first-child)) {
		--enc-color-text-primary: var(--enc-color-text-dimmed-primary);
		--enc-color-text-secondary: var(--enc-color-text-dimmed-secondary);
	}
</style>
