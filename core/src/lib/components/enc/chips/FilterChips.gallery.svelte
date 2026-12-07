<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';
	export const meta: SectionMeta = { id: 'FilterChips', title: 'FilterChips', surfaces: ['app'] };
</script>

<script lang="ts">
	import { t } from '$lib/copy';
	import FilterChips from './FilterChips.svelte';

	const f = t.chips.filter;
	const options = [
		{ value: 'all', label: f.all, count: 24 },
		{ value: 'ready', label: f.ready, count: 9 }
	];
	let shown = $state('all');
</script>

<div class="states" data-ui="enc">
	<div data-state-name="all">
		<FilterChips value={shown} options={options} label={f.label} onchange={(v) => (shown = v)} />
	</div>
	<div data-state-name="ready">
		<FilterChips value="ready" options={options} label={f.label} onchange={() => {}} />
	</div>
	<div data-state-name="none-ready">
		<FilterChips
			value="ready"
			options={[options[0]!, { value: 'ready', label: f.ready, count: 0 }]}
			label={f.label}
			onchange={() => {}}
		/>
	</div>
</div>

<style>
	.states {
		display: grid;
		gap: var(--enc-space-sm);
	}
</style>
