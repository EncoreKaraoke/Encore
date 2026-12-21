<!-- 00-shell §6 SparkRow (A-23 §4): a phone chart row, the C13 row look as one button: the title and its "now" line, a
  sparkline (line and a soft area, decorative), a chevron. It opens the full chart in a sheet. Its name says the title,
  the now line and the series in words, then "Open the chart". -->
<script lang="ts">
	import Back from '$lib/components/enc/icons/Back.svelte';
	import { t } from '$lib/copy/en-admin';

	interface Props {
		title: string;
		now: string;
		kind: 'ok' | 'info' | 'no' | 'bars';
		series: number[];
		/** The series in words for the button's name ("Per day: 3, 5, 2"), set by the screen for its units. */
		words: string;
		chart: 'trend' | 'time' | 'fails' | 'who';
		onopen: () => void;
	}
	let { title, now, kind, series, words, chart, onopen }: Props = $props();
	// The title and the now line are grid items, so the name already has a space between them.
	const sep = ':';
	const tail = $derived(`. ${words}. ${t.admin.metrics.spark.open}`);

	// The prototype's sparkline (admin.js:1066): a 100 × 30 box, the top 2 units kept clear.
	const points = $derived.by(() => {
		const max = Math.max(...series, 0) || 1;
		const n = series.length;
		return series
			.map((v, i) => `${(n > 1 ? (i / (n - 1)) * 100 : 50).toFixed(1)},${(28 - (v / max) * 26).toFixed(1)}`)
			.join(' ');
	});
</script>

<!-- The name is "{title}: {now}. {words}. Open the chart" (A-23 §4), built from the visible words with the rest
	 visually hidden, so it starts with what the row shows (WCAG 2.5.3). -->
<button type="button" class="row" data-chart={chart} onclick={onopen}>
	<span class="tx"><b>{title}<span class="vh">{sep}</span></b><small>{now}<span class="vh">{tail}</span></small></span>
	<span class="end">
		<svg class="spark" data-kind={kind} viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
			<polyline class="area" points="0,30 {points} 100,30" />
			<polyline class="ln" points={points} />
		</svg>
		<span class="chev"><Back aria-hidden="true" /></span>
	</span>
</button>

<style>
	/* The prototype's `.setr` and its `.end`: when the title needs the width, the sparkline and chevron wrap under it
	   at the end rather than squeezing the text to a word a line (320). */
	.row {
		appearance: none;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-sm);
		width: 100%;
		min-height: var(--enc-size-row);
		padding: var(--enc-space-sm) var(--enc-space-base);
		border: 0;
		background: transparent;
		color: var(--enc-color-text-primary);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.row:active {
		background: var(--enc-color-surface-pressed);
	}
	.tx {
		display: grid;
		flex: 1 1 calc(var(--enc-size-tile-rail) * 1.3);
		gap: var(--enc-space-3xs);
		min-width: 0;
	}
	.end {
		display: flex;
		flex: none;
		align-items: center;
		gap: var(--enc-space-sm);
		margin-left: auto;
	}
	small {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	.vh {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	.spark {
		flex: none;
		width: calc(var(--enc-size-tile) * 0.5);
		height: var(--enc-space-xl);
		overflow: visible;
	}
	.ln {
		fill: none;
		stroke-width: 2;
		vector-effect: non-scaling-stroke;
		stroke-linejoin: round;
		stroke-linecap: round;
	}
	.area {
		stroke: none;
		opacity: var(--enc-opacity-fill);
	}
	.spark[data-kind='ok'] {
		--k: var(--enc-color-accent-add);
	}
	.spark[data-kind='info'] {
		--k: var(--enc-color-accent-late);
	}
	.spark[data-kind='no'] {
		--k: var(--enc-color-status-error-fg);
	}
	.spark[data-kind='bars'] {
		--k: var(--enc-color-accent-cheer);
	}
	.ln {
		stroke: var(--k);
	}
	.area {
		fill: var(--k);
	}
	.chev {
		display: flex;
		flex: none;
		transform: rotate(180deg);
		color: var(--enc-color-text-secondary);
	}
	.chev :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	@media (width <= 22em) {
		.spark {
			width: calc(var(--enc-size-tile) * 0.35);
		}
	}
</style>
