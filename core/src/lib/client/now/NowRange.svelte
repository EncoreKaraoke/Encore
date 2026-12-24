<!-- ENC-NGBE-010 (NEW-02, now.md `now-range`; AT-BE-11): Now's Range row under Key and Guide. Collapsed, the word, the
  mini bar and "G#3–C5"; open, the C2–C6 bar (the band the song sits in, its extremes, the 5th–95th block) and its span.
  Key slides all of it. A song with no range data has no row. Your song (ENC-NGNOW-005) has the same row for its
  queued song. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import Up from '$lib/components/enc/icons/Up.svelte';
	import RangeMeter from './RangeMeter.svelte';
	import { rangeMeter } from './range';

	let { range, keyShift }: { range: Parameters<typeof rangeMeter>[0]; keyShift: number } = $props();

	const s = t.turn.sound;
	const AXIS = ['C2', 'C3', 'C4', 'C5', 'C6'];
	const m = $derived(rangeMeter(range, keyShift));
	let open = $state(false);
	const id = $props.id();
	const pct = (f: number) => `${(f * 100).toFixed(1)}%`;
</script>

{#if m}
	<button
		type="button"
		class="rng"
		data-now-range
		aria-label={s.rangeAria(m.low, m.high)}
		aria-expanded={open}
		aria-controls={id}
		onclick={() => (open = !open)}
	>
		<span class="k" aria-hidden="true">{s.range}</span><RangeMeter m={m} /><Up
			aria-hidden="true"
			class={open ? 'chev' : 'chev shut'}
		/>
	</button>
	<div id={id} class="open" hidden={!open}>
		<div class="rbar" aria-hidden="true">
			<span class="z" style:left={pct(m.zone.left)} style:width={pct(m.zone.width)}>{m.band}</span>
			<span class="w" style:left={pct(m.lo)} style:width={pct(m.hi - m.lo)}></span>
			<span class="b" style:left={pct(m.left)} style:width={pct(m.width)}></span>
			{#each AXIS as a, i (a)}<span
					class="ax"
					class:lo={i === 0}
					class:hi={i === AXIS.length - 1}
					style:left={pct(i / (AXIS.length - 1))}>{a}</span
				>{/each}
		</div>
		<p class="oct"><span class="vh">{s.rangeBand(m.band)}</span>{s.octaves(m.octaves)}</p>
	</div>
{/if}

<style>
	/* The prototype's `.rng`: the word in Key and Guide's column, the mini bar, the readout, the chevron. */
	.rng {
		appearance: none;
		display: grid;
		grid-template-columns: 4.5rem minmax(0, 1fr) auto auto;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--enc-color-text-primary);
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	.k {
		font-size: var(--enc-font-size-phone-body);
		color: var(--enc-color-text-secondary);
	}
	.rng :global(.chev) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-text-secondary);
	}
	.rng :global(.chev.shut) {
		transform: rotate(180deg);
	}
	/* `.rbar`: the band's zone with its word, the extremes as a hairline, the block on it, the axis notes under. */
	.rbar {
		position: relative;
		height: 3.5rem;
		margin-block: var(--enc-space-xs) var(--enc-space-sm);
	}
	.rbar span {
		position: absolute;
	}
	.z {
		top: 0;
		height: 2.3rem;
		padding: 0 var(--enc-space-xs);
		border-radius: var(--enc-radius-sm);
		background: var(--enc-color-surface-raised);
		font-size: var(--enc-font-size-phone-min);
		color: var(--enc-color-text-secondary);
	}
	.w {
		top: 1.55rem;
		height: var(--enc-border-tube-pressed);
		background: var(--enc-color-text-secondary);
	}
	.b {
		top: 1.2rem;
		height: 0.9rem;
		border-radius: var(--enc-border-tube-pressed);
		background: var(--enc-color-accent-add);
	}
	.ax {
		top: 2.5rem;
		transform: translateX(-50%);
		font-size: var(--enc-font-size-phone-min);
		color: var(--enc-color-text-secondary);
	}
	/* The ends sit inside the bar, so C2 and C6 are not cut at the screen's edge. */
	.ax.lo {
		transform: none;
	}
	.ax.hi {
		transform: translateX(-100%);
	}
	.oct {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
</style>
