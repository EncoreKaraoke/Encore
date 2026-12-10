<!-- KeyStepper in the A-03 gallery (DS-25): live, at each limit, disabled with its reason, and disabled described by
  a reason the screen shows once. -->
<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'KeyStepper', title: 'KeyStepper', surfaces: ['app'] };
</script>

<script lang="ts">
	import KeyStepper from './KeyStepper.svelte';
	import { t } from '$lib/copy';

	let value = $state(0);
</script>

<div class="states">
	<div data-state="live"><KeyStepper value={value} min={-4} max={4} onchange={(v) => (value = v)} /></div>
	<div data-state="min"><KeyStepper value={-4} min={-4} max={4} onchange={() => {}} /></div>
	<div data-state="max"><KeyStepper value={4} min={-4} max={4} onchange={() => {}} /></div>
	<!-- The sound sheet's reason (SoundSheet), and G-23's Deck form: one reason for both controls, by id. -->
	<div data-state="disabled">
		<KeyStepper value={2} min={-4} max={4} onchange={() => {}} disabled disabledReason={t.turn.sound.keyOff} />
	</div>
	<div data-state="described">
		<KeyStepper value={2} min={-4} max={4} onchange={() => {}} disabled aria-describedby="key-wait" />
		<p id="key-wait">{t.state.conn.wait}</p>
	</div>
</div>

<style>
	.states {
		display: grid;
		gap: var(--enc-space-sm);
	}
</style>
