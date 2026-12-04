<!-- GuideSwitch in the A-03 gallery (DS-25): live, each option pressed, and disabled with its reason. -->
<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'GuideSwitch', title: 'GuideSwitch', surfaces: ['app'] };
</script>

<script lang="ts">
	import GuideSwitch from './GuideSwitch.svelte';
	import { t } from '$lib/copy';

	let value = $state<'off' | 'low' | 'full'>('low');
</script>

<div class="states">
	<div data-state="live"><GuideSwitch value={value} onchange={(v) => (value = v)} /></div>
	{#each ['off', 'full'] as const as v (v)}
		<div data-state={v}><GuideSwitch value={v} onchange={() => {}} /></div>
	{/each}
	<div data-state="disabled">
		<GuideSwitch value="off" onchange={() => {}} disabled disabledReason={t.playlist.row.cantAdd} />
	</div>
</div>

<style>
	.states {
		display: grid;
		gap: var(--enc-space-sm);
	}
</style>
