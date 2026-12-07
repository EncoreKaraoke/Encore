<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';
	// C15 as the See all page (G-07) uses it: the filter chips over a list whose rows carry tags.
	export const meta: SectionMeta = { id: 'C15', title: 'Chips and tags', surfaces: ['app'] };
</script>

<script lang="ts">
	import { t } from '$lib/copy';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import Close from '$lib/components/enc/icons/Close.svelte';
	import Tag from '../tag/Tag.svelte';
	import FilterChips from './FilterChips.svelte';

	const f = t.chips.filter;
	let shown = $state('all');
</script>

<div class="c15" data-ui="enc">
	<FilterChips
		value={shown}
		options={[
			{ value: 'all', label: f.all, count: 3 },
			{ value: 'ready', label: f.ready, count: 1 }
		]}
		label={f.label}
		onchange={(v) => (shown = v)}
	/>
	<div class="tags">
		<Tag variant="ok" icon={Check} label={t.chips.tag.ready} />
		{#if shown === 'all'}
			<Tag variant="warn" icon={Clock} label={t.song.tag.prep} />
			<Tag variant="no" icon={Close} label={t.song.tag.cant} />
		{/if}
	</div>
</div>

<style>
	.c15 {
		display: grid;
		gap: var(--enc-space-sm);
	}
	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-3xs);
	}
</style>
