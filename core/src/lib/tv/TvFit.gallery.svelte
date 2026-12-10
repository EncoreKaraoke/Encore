<!-- The measured fit (ENC-TVF-005, SHARED §5, 04 §3) as T-02's Who's here draws it, TV frame only (DL-BLD-08): 5–8
  people are chips fit once per change by `watchFit`, "+ n more" for the rest; 9 and up are bubbles and "n here". The
  host chip sits beside the row, never in it, and is never shrunk (#5115). -->
<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'TV-fit', title: 'TV measured fit', surfaces: ['tv'] };
</script>

<script lang="ts">
	import type { Slot, TvSnapshot } from '$lib/contract';
	import type { RoomControl } from '$lib/contract/roles';
	import WhosHere from './lobby/WhosHere.svelte';

	// Newest first; Alex is the host. The 8 newest fill the row at 100 %, so at font scale 1.3 some no longer fit.
	const NAMES = ['Priya', 'Mateo', 'Hannah', 'Jonas', 'Amara', 'Felix', 'Sofia', 'Ravi', 'Ana', 'Lee'].concat([
		'Kim',
		'Raj',
		'Noor',
		'Eli',
		'Ivy',
		'Omar',
		'Bea',
		'Finn',
		'Gus',
		'Alex'
	]);
	const people: TvSnapshot['people'] = Object.fromEntries(
		NAMES.map((n, i) => [`s${i}`, { firstName: n, slot: ((i % 10) + 1) as Slot }])
	);
	/** `count` people here, the 8 newest named (the snapshot's `newest`); the host's chip lists its `locks`. */
	const hereOf = (count: number, locks: RoomControl[] = []): TvSnapshot['here'] => ({
		count,
		newest: NAMES.slice(0, Math.min(count, 8)).map((_, i) => ({ singerId: `s${i}` })),
		host: { by: { singerId: `s${NAMES.length - 1}` }, locks }
	});
</script>

<div class="frame">
	<!-- A host who locked Skip and The line: the chip says so, so the row has less room (#4689). -->
	<div data-state="fit"><WhosHere here={hereOf(8, ['skip', 'line'])} people={people} notices={[]} /></div>
	<div data-state="bubbles"><WhosHere here={hereOf(20)} people={people} notices={[]} /></div>
</div>

<style>
	.frame {
		display: grid;
		/* The lobby's own column: the row gets the frame's width, never its content's, so the fit has a limit. */
		grid-template-columns: minmax(0, 1fr);
		gap: var(--enc-space-xl);
		padding: var(--enc-size-tv-safe-y) var(--enc-size-tv-safe-x);
	}
</style>
