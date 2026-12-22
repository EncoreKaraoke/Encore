<!-- G-28 §3's pick row: one radio of Who with, the open call or one person here, with the round check on the right.
  Screen-local: no 02 component is a radio pick row (C13's select rows are settings); the row and its check are the
  kit's TickRow. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import type { PersonView } from '$lib/party/types';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import TickRow from '$lib/components/enc/tick-row/TickRow.svelte';

	let {
		person,
		checked,
		focusable,
		onpick
	}: { person: PersonView | null; checked: boolean; focusable: boolean; onpick: () => void } = $props();
</script>

<TickRow
	kind="radio"
	on={checked}
	fade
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
</TickRow>

<style>
	/* #5769: no narrower than its longest word, so "anyone" stays whole (it was "anyon / e"); the check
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
	.add :global(svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
	}
</style>
