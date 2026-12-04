<!-- 00-shell §6 StackBar (A-23 §4): one song's time split as a bar of four parts (waiting striped, download, stems,
  lyrics) against a shared scale, with its label (a link to A-24 when `href` is given) and the total at the end. The
  bar is one `role="img"` whose label says every part; a part's own words show inside it only when they fit, and never
  at 130 % text. -->
<script lang="ts" module>
	export type StackPart = { id: 'wait' | 'fetch' | 'stems' | 'lyrics'; sec: number };
</script>

<script lang="ts">
	import { t } from '$lib/copy/en-admin';
	import { dur } from '../format';

	interface Props {
		label: string;
		href?: string;
		parts: StackPart[];
		/** Seconds at full width: the longest bar in the group, so bars compare. */
		scale: number;
	}
	let { label, href, parts, scale }: Props = $props();
	const words = t.admin.metrics.part;

	const total = $derived(parts.reduce((n, p) => n + p.sec, 0));
	const shown = $derived(
		parts
			.filter((p) => p.sec > 0)
			.map((p) => {
				const pct = scale > 0 ? (p.sec / scale) * 100 : 0;
				return { ...p, pct, text: `${words[p.id]} ${dur(p.sec)}` };
			})
	);

	/** A part's words show only while they fit inside it, measured, at any width (the prototype guessed by percent). */
	function fits(el: HTMLElement) {
		const seg = el.parentElement!;
		const check = () => {
			el.hidden = false;
			el.hidden = el.scrollWidth > seg.clientWidth;
		};
		const ro = new ResizeObserver(check);
		ro.observe(seg);
		return { destroy: () => ro.disconnect() };
	}
	const aria = $derived(`${label}: ${parts.map((p) => `${words[p.id]} ${dur(p.sec)}`).join(', ')}`);
</script>

<div class="row" data-part="stack-bar">
	<span class="lab">
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the caller passes a resolved A-24 path -->
		{#if href}<a href={href}>{label}</a>{:else}{label}{/if}
	</span>
	<span class="bar" role="img" aria-label={aria}>
		{#each shown as p (p.id)}
			<span class="seg" data-k={p.id} style:width="{p.pct.toFixed(2)}%"><span class="in" use:fits>{p.text}</span></span>
		{/each}
	</span>
	<span class="tot">{dur(total)}</span>
</div>

<style>
	.row {
		display: grid;
		grid-template-columns: minmax(0, calc(var(--enc-size-tile) * 0.95)) minmax(0, 1fr) auto;
		gap: var(--enc-space-xs) var(--enc-space-md);
		align-items: center;
	}
	.lab {
		min-width: 0;
		font-size: var(--enc-font-size-phone-small);
		overflow-wrap: anywhere;
	}
	.lab a {
		display: inline-flex;
		align-items: center;
		min-height: var(--enc-size-tap-min);
		color: var(--enc-color-text-primary);
	}
	.bar {
		display: flex;
		min-width: 0;
		height: var(--enc-size-tap-min);
		overflow: hidden;
		border-radius: var(--enc-radius-xs);
		background: var(--enc-color-surface-sunken);
	}
	.seg {
		display: flex;
		align-items: center;
		justify-content: center;
		min-width: 1px;
		overflow: hidden;
		color: var(--enc-color-text-on-neon);
		font-size: var(--enc-font-size-phone-min);
		font-weight: var(--enc-font-weight-bold);
		white-space: nowrap;
	}
	.seg + .seg {
		border-left: var(--enc-border-hairline) solid var(--enc-color-bg);
	}
	.seg[data-k='wait'] {
		background: repeating-linear-gradient(
			135deg,
			var(--enc-color-line-2) 0 0.2rem,
			var(--enc-color-surface-raised) 0.2rem 0.4rem
		);
		color: var(--enc-color-text-primary);
	}
	.seg[data-k='fetch'] {
		background: var(--enc-color-accent-add);
	}
	.seg[data-k='stems'] {
		background: var(--enc-color-accent-primary);
	}
	.seg[data-k='lyrics'] {
		background: var(--enc-color-accent-late);
	}
	/* A-23 §5: at 130 % only the total shows; the bar's label still says every part. */
	:global(html[data-text='130']) .in {
		display: none;
	}
	.tot {
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-bold);
		font-variant-numeric: tabular-nums;
	}
	@media (width <= 36em) {
		.row {
			grid-template-columns: minmax(0, 1fr) auto;
		}
		.bar {
			grid-column: 1 / -1;
			grid-row: 2;
		}
	}
</style>
