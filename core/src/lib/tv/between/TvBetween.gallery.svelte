<!-- ENC-NGTV-002: the next-gen Between stage in each phase and header state, in the room the header leaves it inside
  the safe frame at 960 × 540 (tv.md §1: between-empty, between-next, offline, couldntplay; plus a duet and a long
  artist). Gallery only until R-TV's switch. -->
<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'NG-TV-between', title: 'Next-gen TV Between', surfaces: ['tv'] };
</script>

<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import type { Slot } from '$lib/party/tv-view';
	import type { PersonView } from '$lib/party/types';
	import { QUIET_ZONE, qrShape } from '$lib/components/enc/qr/qr';
	import TvBetween from './TvBetween.svelte';

	const person = (id: string, firstName: string, slot: Slot): PersonView => ({
		id,
		name: firstName,
		firstName,
		slot,
		here: true,
		away: false,
		isHost: false,
		joinedAt: '2026-12-22T20:00:00Z',
		sungTonight: 1
	});
	const sam = person('p-sam', 'Sam', 2);
	const priya = person('p-priya', 'Priya', 3);
	const jo = person('p-jo', 'Jo', 4);
	const lee = person('p-lee', 'Lee', 5);
	const bo = person('p-bo', 'Bo', 7);
	const kai = person('p-kai', 'Kai', 8);
	// The server's QR string (tv-snapshot.ts `qrSvg`), as TvParts.gallery builds it.
	const qr = (() => {
		const { size, d } = qrShape('http://192.168.1.20:3000/?room=PINE42');
		const side = size + 2 * QUIET_ZONE;
		return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-QUIET_ZONE} ${-QUIET_ZONE} ${side} ${side}" shape-rendering="crispEdges"><path d="${d}"/></svg>`;
	})();
	const africa = { title: 'Africa', artist: 'Toto' };

	const variants: (Pick<ComponentProps<typeof TvBetween>, 'next' | 'then' | 'more' | 'dim'> & { id: string })[] = [
		{ id: 'empty', next: null },
		{ id: 'next', next: { who: sam, song: africa }, then: [{ who: priya }, { who: jo }], more: 9 },
		{
			id: 'duet',
			next: { who: bo, partner: kai, song: { title: 'Shallow', artist: 'Lady Gaga & Bradley Cooper' } },
			then: [{ who: sam }, { who: priya }]
		},
		{
			id: 'long',
			next: {
				who: jo,
				song: { title: 'Bohemian Rhapsody', artist: 'Queen with the London Symphony Orchestra and Chorus' }
			},
			then: [{ who: lee }],
			more: 0
		},
		{ id: 'offline', next: { who: sam, song: africa }, then: [{ who: priya }, { who: jo }], more: 9, dim: true },
		{
			id: 'couldnt-play',
			next: { who: priya, song: { title: 'Zombie', artist: 'The Cranberries' } },
			then: [{ who: jo }, { who: lee }],
			more: 9
		}
	];
</script>

<div class="list">
	{#each variants as v (v.id)}
		<div class="screen" data-part={v.id}>
			<TvBetween next={v.next} then={v.then} more={v.more} qrSvg={qr} code="PINE42" dim={v.dim} />
		</div>
	{/each}
</div>

<style>
	.list {
		display: grid;
		gap: var(--enc-space-lg);
	}
	/* The stage's room at 960 × 540: the safe frame less the header's 3.4rem. */
	.screen {
		inline-size: calc(60rem - 2 * var(--enc-size-tv-safe-x));
		block-size: calc(33.75rem - 2 * var(--enc-size-tv-safe-y) - 3.4rem);
	}
</style>
