<!-- ENC-NGTV-003: the You're up splash, hero A, over a whole 16:9 screen (tv.md §1: splash-a, splash-a-lilac,
  splash-a-pink; plus a duet and a long name). Gallery only until R-TV's switch. -->
<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'NG-TV-splash', title: "Next-gen TV You're up", surfaces: ['tv'] };
</script>

<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import type { Slot } from '$lib/party/tv-view';
	import type { PersonView } from '$lib/party/types';
	import TvSplash from './TvSplash.svelte';

	const person = (firstName: string, slot: Slot): PersonView => ({
		id: `p-${firstName.toLowerCase()}-${slot}`,
		name: firstName,
		firstName,
		slot,
		here: true,
		away: false,
		isHost: false,
		joinedAt: '2026-12-22T20:00:00Z',
		sungTonight: 1
	});
	const africa = { title: 'Africa', artist: 'Toto' };

	const variants: (ComponentProps<typeof TvSplash> & { id: string })[] = [
		{ id: 'cyan', who: person('Sam', 2), song: africa, left: 8 },
		{ id: 'lilac', who: person('Sam', 4), song: africa, left: 8 },
		{ id: 'pink', who: person('Sam', 1), song: africa, left: 8 },
		{
			id: 'duet',
			who: person('Bo', 7),
			partner: person('Kai', 8),
			song: { title: 'Shallow', artist: 'Lady Gaga & Bradley Cooper' },
			left: 5
		},
		// Names past the fit's comfort: 26 characters with spaces, and 24 with none to break at (the #6065 review).
		{ id: 'long-spaced', who: person('Annemarie Wilhelmina Moss', 3), song: africa, left: 8 },
		{ id: 'long-unbroken', who: person('Wolfeschlegelsteinhausen', 9), song: africa, left: 8 },
		{ id: 'long', who: person('Gwendolyn', 6), song: { title: 'Zombie', artist: 'The Cranberries' }, left: 1 }
	];
</script>

<div class="list">
	{#each variants as v (v.id)}
		<div class="screen" data-part={v.id}>
			<TvSplash who={v.who} partner={v.partner} song={v.song} left={v.left} />
		</div>
	{/each}
</div>

<style>
	.list {
		display: grid;
		gap: var(--enc-space-lg);
	}
	/* The whole screen, at the frame's width (the gallery's padding takes a little of 960). */
	.screen {
		position: relative;
		inline-size: 100%;
		aspect-ratio: 16 / 9;
		background: var(--enc-color-surface-base);
	}
</style>
