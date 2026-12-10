<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'C10', title: 'Cheer control', surfaces: ['app'] };
</script>

<script lang="ts">
	// Every C10 state (02 C10): closed, open, the room pulse on Clap and on a folded reaction, the "Nice!" rest;
	// offline (G-27 §5: the buttons stay, disabled, closed and open); and off (nothing playing, you're singing, or the
	// room's reactions off), which renders nothing.
	import CheerButton from './CheerButton.svelte';
	import ReactionsAccordion, { type Reaction } from './ReactionsAccordion.svelte';

	const SINGER = 'Theo';
	let closed = $state(false);
	let opened = $state(true);
	let sent = $state<Reaction[]>([]);
	const onreact = (r: Reaction) => (sent = [...sent, r]);
</script>

<div class="states">
	<div data-state="closed">
		<ReactionsAccordion bind:open={closed} roomReaction={null} disabled={false} name={SINGER} onreact={onreact} />
	</div>
	<div data-state="open">
		<ReactionsAccordion bind:open={opened} roomReaction={null} disabled={false} name={SINGER} onreact={onreact} />
	</div>
	<div data-state="room-clap">
		<ReactionsAccordion open={false} roomReaction="clap" disabled={false} name={SINGER} onreact={onreact} />
	</div>
	<div data-state="room-folded">
		<ReactionsAccordion open={false} roomReaction="fire" disabled={false} name={SINGER} onreact={onreact} />
	</div>
	<div data-state="resting">
		<CheerButton name={SINGER} resting={true} onclick={() => {}} />
	</div>
	<div data-state="offline">
		<ReactionsAccordion open={false} roomReaction={null} disabled={false} off name={SINGER} onreact={onreact} />
	</div>
	<div data-state="offline-open">
		<ReactionsAccordion open={true} roomReaction={null} disabled={false} off name={SINGER} onreact={onreact} />
	</div>
	<div data-state="off">
		<ReactionsAccordion open={false} roomReaction={null} disabled={true} name={SINGER} onreact={onreact} />
	</div>
	<output data-sent={sent.join(' ')} hidden></output>
</div>

<style>
	.states {
		display: grid;
		gap: var(--enc-space-md);
		max-width: calc(var(--enc-size-tile-rail) * 3);
	}
</style>
