<!-- G-28 §3's pick row: one radio of Who with, the open call or one person here, with the round check on the right.
  Screen-local: no 02 component is a radio pick row (C13's select rows are settings). -->
<script lang="ts">
	import { t } from '$lib/copy';
	import type { PersonView } from '$lib/party/types';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';

	let {
		person,
		checked,
		focusable,
		onpick
	}: { person: PersonView | null; checked: boolean; focusable: boolean; onpick: () => void } = $props();
</script>

<button
	type="button"
	role="radio"
	class="pick"
	aria-checked={checked}
	tabindex={focusable ? 0 : -1}
	data-who={person ? person.id : 'open'}
	onclick={onpick}
>
	{#if person}
		<!-- Someone away is still offered, without the Away word (ruling: the prototype's Who with draws none). -->
		<span class="chip"><SingerChip person={{ ...person, away: false }} size="md" showHost /></span>
	{:else}
		<span class="add" aria-hidden="true"><Plus /></span>
		<span class="who"><b>{t.duet.who.open}</b></span>
	{/if}
	<span class="check" aria-hidden="true"><Check /></span>
</button>

<style>
	.pick {
		appearance: none;
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		width: 100%;
		min-height: var(--enc-size-row);
		padding: var(--enc-space-2xs) var(--enc-space-md) var(--enc-space-2xs) var(--enc-space-2xs);
		border: var(--enc-border-line) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-primary);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	/* #5769: no narrower than its longest word, so at 200 % text "anyone" stays whole (it was "anyon / e"); the check
	   gives up a little of the row's end padding instead. */
	.who {
		display: grid;
		flex: 1;
		overflow-wrap: break-word;
	}
	/* A person's chip hugs the name (the prototype's `.pick .singer`); the check keeps the row's end. */
	.chip {
		display: flex;
		flex: 0 1 auto;
		min-width: 0;
	}
	/* The open call's mark: a dashed circle the size of an avatar, holding a plus. */
	.add {
		display: grid;
		place-items: center;
		flex: none;
		width: var(--enc-size-avatar);
		height: var(--enc-size-avatar);
		border: var(--enc-border-line) dashed var(--enc-color-accent-add);
		border-radius: 50%;
		color: var(--enc-color-accent-add);
		/* The prototype's `.open-call .ico` sits in from the row's edge, past where a chip's own border would be. */
		margin-left: var(--enc-space-2xs);
	}
	.add :global(svg),
	.check :global(svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
	}
	.check {
		display: grid;
		place-items: center;
		flex: none;
		margin-left: auto;
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		/* The prototype's `.pick .ck`: the tube-weight ring, so the empty radio reads at a glance. */
		border: var(--enc-border-tube) solid var(--enc-color-border-strong);
		border-radius: 50%;
	}
	.check :global(svg) {
		opacity: 0;
		transition: opacity var(--enc-motion-duration-tap) var(--enc-motion-easing-out);
	}
	.pick[aria-checked='true'] {
		border-color: var(--enc-color-accent-add);
		background: var(--enc-color-surface-pressed);
	}
	.pick[aria-checked='true'] .check {
		border-color: var(--enc-color-accent-add);
		background: var(--enc-color-accent-add);
		color: var(--enc-color-text-on-neon);
	}
	.pick[aria-checked='true'] .check :global(svg) {
		opacity: 1;
	}
</style>
