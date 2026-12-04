<!-- SongArt in the A-03 gallery (DS-25): each sign colour at row and tile size, unlit, and the blank art. -->
<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'SongArt', title: 'SongArt', surfaces: ['app'] };
</script>

<script lang="ts">
	import SongArt from './SongArt.svelte';

	const colours = ['pink', 'cyan', 'orange', 'lilac'] as const;
</script>

<div class="arts">
	{#each colours as c (c)}<SongArt song={{ id: c, signColour: c }} />{/each}
	<SongArt song={{ id: 'unlit', signColour: 'pink' }} lit={false} />
	<SongArt song={null} />
</div>
<div class="arts">
	{#each colours as c (c)}<span class="tile"><SongArt song={{ id: c, signColour: c }} size="tile" /></span>{/each}
</div>

<style>
	.arts {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-md);
	}
	.tile {
		width: var(--enc-size-tile-rail);
	}
</style>
