<script lang="ts">
	// The host's whole-song nudge (proposal 32): Earlier and Later move every line on the TV at once, live, with no
	// re-time. Each tap sends the whole value, one request at a time, so a fast run of taps lands on the last one.
	import { LYRICS_OFFSET_STEP_MS, MAX_LYRICS_OFFSET_MS } from '$lib/contract';
	import { Button } from '$lib/components/ui/button';
	import Icon from '$lib/ui/Icon.svelte';
	import InfoTip from '$lib/ui/InfoTip.svelte';

	interface Props {
		/** The nudge as stored, in ms; negative shows the words earlier. */
		offsetMs: number;
		/** Store a nudge: the value as stored, or null when it did not land. */
		send: (offsetMs: number) => Promise<number | null>;
	}
	let { offsetMs, send }: Props = $props();

	let stored = $state(0);
	let shown = $state(0);
	let busy = false;
	let wanted: number | null = null;
	// Follow the page's value unless a tap is in flight, which would otherwise be pulled back mid-run.
	$effect(() => {
		const next = offsetMs;
		if (!busy && wanted === null) stored = shown = next;
	});

	async function move(step: number) {
		const next = Math.max(-MAX_LYRICS_OFFSET_MS, Math.min(MAX_LYRICS_OFFSET_MS, shown + step));
		if (next === shown) return;
		shown = wanted = next;
		if (busy) return;
		busy = true;
		while (wanted !== null) {
			const target: number = wanted;
			wanted = null;
			const landed = await send(target);
			if (landed === null) {
				wanted = null;
				shown = stored;
				break;
			}
			stored = landed;
			if (wanted === null) shown = landed;
		}
		busy = false;
	}

	// −/+ steppers around an ms readout (#1468); the words "early" and "late" are for a screen reader.
	const readout = $derived(`${shown > 0 ? '+' : shown < 0 ? '−' : ''}${Math.abs(shown)} ms`);
	const said = $derived(shown === 0 ? ', words as timed' : shown < 0 ? ' early' : ' late');
</script>

<!-- A div: the page's own "Timing" section names this region. -->
<div class="nudge">
	<!-- aria-disabled, not disabled, at the limit: a disabled button drops the focus it holds (move() no-ops there). -->
	<Button
		variant="secondary"
		size="tap"
		aria-label="Earlier"
		aria-disabled={shown <= -MAX_LYRICS_OFFSET_MS}
		onclick={() => void move(-LYRICS_OFFSET_STEP_MS)}><Icon name="minus" /></Button
	>
	<p class="value" role="status" aria-live="polite">{readout}<span class="vh">{said}</span></p>
	<Button
		variant="secondary"
		size="tap"
		aria-label="Later"
		aria-disabled={shown >= MAX_LYRICS_OFFSET_MS}
		onclick={() => void move(LYRICS_OFFSET_STEP_MS)}><Icon name="plus" /></Button
	>
	<InfoTip text="Every line moves together. To fix one line, fix its words above; Encore times them again." />
</div>

<style>
	/* Flat on the song page's ground: no card inside the page (#1433). One row: −, the readout, +, and the (i). */
	.nudge {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		gap: var(--space-md);
	}
	.value {
		min-width: 6ch;
		margin: 0;
		text-align: center;
		font-size: var(--ph-text-2xl);
		font-weight: 700;
		color: var(--ink);
		font-variant-numeric: tabular-nums;
	}
	/* The keycap's own inert look (dashed, dim), which it keys on `:enabled` and so would not show here. */
	.nudge :global([aria-disabled='true']) {
		border-style: dashed;
		border-color: var(--line-strong);
		color: var(--ink-dim);
	}
</style>
