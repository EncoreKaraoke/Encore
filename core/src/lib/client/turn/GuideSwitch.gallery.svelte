<!-- GuideSwitch in the A-03 gallery (DS-25): live, each option pressed, disabled with its reason, and disabled
  described by a reason the screen shows once. -->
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
		<GuideSwitch value="off" onchange={() => {}} disabled disabledReason={t.turn.sound.guideOff} />
	</div>
	<!-- G-23's Deck form: one reason the screen shows once, by id. -->
	<div data-state="described">
		<GuideSwitch value="low" onchange={() => {}} disabled aria-describedby="guide-wait" />
		<p id="guide-wait">{t.state.conn.wait}</p>
	</div>
</div>

<style>
	.states {
		display: grid;
		gap: var(--enc-space-sm);
	}
</style>
