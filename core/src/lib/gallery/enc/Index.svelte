<script lang="ts">
	import { page } from '$app/state';
	import { FRAMES, PHASES, TEXT_SIZES, frameQuery, parseFrameParams, sectionIds, type FrameParams } from './registry';

	// The sections' source text only (no imports), as Frame reads it: every id, DUE or not, admin-only included.
	const ids = sectionIds(
		import.meta.glob<string>('/src/lib/**/*.gallery.svelte', { query: '?raw', import: 'default', eager: true })
	);

	const init = parseFrameParams(page.url.searchParams);
	let p = $state<FrameParams>(init);

	const size = $derived(FRAMES[p.frame]);
	const src = $derived(`/components/enc/frame?${frameQuery(p)}`);
	const textLabel = (t: number) => (p.frame === 'tv' ? (t / 100).toFixed(1) : `${t}%`);
</script>

<div class="index">
	<div class="bar" role="toolbar" aria-label="Gallery frame">
		<div class="group" role="group" aria-label="Frame">
			{#each Object.keys(FRAMES) as f (f)}
				<button aria-pressed={p.frame === f} onclick={() => (p.frame = f as FrameParams['frame'])}>
					{f === 'tv' ? 'TV 960×540' : `${f} ${FRAMES[f as 'phone' | 'wide'].width}`}
				</button>
			{/each}
		</div>
		<div class="group" role="group" aria-label="Text">
			{#each TEXT_SIZES as t (t)}
				<button aria-pressed={p.text === t} onclick={() => (p.text = t)}>{textLabel(t)}</button>
			{/each}
		</div>
		<div class="group" role="group" aria-label="Phase">
			{#each PHASES as ph (ph)}
				<button aria-pressed={p.phase === ph} onclick={() => (p.phase = ph)}>{ph}</button>
			{/each}
		</div>
		<button aria-pressed={p.reduceMotion} onclick={() => (p.reduceMotion = !p.reduceMotion)}>Reduce motion</button>
		<select aria-label="Section" bind:value={p.section}>
			<option value={null}>All</option>
			{#each ids as id (id)}
				<option value={id}>{id}</option>
			{/each}
		</select>
	</div>
	<iframe
		title="Gallery frame"
		src={src}
		data-frame={p.frame}
		style:width="{size.width}px"
		style:height="{size.height}px"
	></iframe>
</div>

<style>
	.index {
		display: grid;
		gap: var(--enc-space-md);
		padding: var(--enc-space-md);
		justify-items: start;
	}
	.bar,
	.group {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-xs);
		align-items: center;
	}
	.bar {
		gap: var(--enc-space-md);
	}
	button,
	select {
		min-height: 2.75rem;
		padding-inline: var(--enc-space-sm);
		border: 1px solid var(--enc-color-text-dim);
		border-radius: var(--enc-radius-pill);
		background: transparent;
		color: var(--enc-color-text-primary);
		font-size: var(--enc-font-size-phone-label);
	}
	button[aria-pressed='true'] {
		background: var(--enc-color-text-primary);
		color: var(--enc-color-bg);
	}
	/* An outline, not a border: the frame's viewport must be the full 390 / 1280 / 960 × 540. */
	iframe {
		border: 0;
		outline: 1px solid var(--enc-color-text-dim);
		flex: none;
	}
</style>
