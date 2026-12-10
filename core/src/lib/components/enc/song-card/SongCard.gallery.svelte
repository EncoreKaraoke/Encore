<!-- C2 in the A-03 gallery (DS-25). The first groups are the parity fixtures (QA-04): the prototype's own songs, with
  its colours and tags, each group cropped against the prototype route it names. Then every other state 02 C2 lists. -->
<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'C2', title: 'Song card', surfaces: ['app'] };
</script>

<script lang="ts">
	import type { SongView } from '$lib/party/types';
	import { tagsOf } from '$lib/party/song-view';
	import SkeletonRows from '$lib/components/enc/loading/SkeletonRows.svelte';
	import SkeletonTiles from '$lib/components/enc/loading/SkeletonTiles.svelte';
	import SongCard from './SongCard.svelte';

	// party.js / data.js at ui-polish-3: id, title, artist, year and colour as the prototype draws them. The tags come
	// from `tagsOf`, as every screen's do, so the short labels and the prep tag's spoken name are the real ones (#5101).
	type Live = { state?: SongView['state']; duet?: boolean; sung?: number };
	const song = (
		id: string,
		title: string,
		artist: string,
		year: number,
		signColour: SongView['signColour'],
		{ state = 'ready', duet = false, sung }: Live = {}
	): SongView => ({
		id,
		title,
		artist,
		year,
		signColour,
		durationSec: 200,
		state,
		duet,
		tags: tagsOf({ state, duet, sung })
	});

	const totalEclipse = song('total-eclipse', 'Total Eclipse of the Heart', 'Bonnie Tyler', 1983, 'pink', { sung: 3 });
	const livin = song('livin-prayer', "Livin' on a Prayer", 'Bon Jovi', 1986, 'orange', { state: 'prep' });
	const shallow = song('shallow', 'Shallow', 'Lady Gaga & Bradley Cooper', 2018, 'lilac', { duet: true, sung: 3 });
	const dancing = song('dancing-queen', 'Dancing Queen', 'ABBA', 1976, 'pink', { sung: 5 });
	const valerie = song('valerie', 'Valerie', 'Amy Winehouse', 2007, 'orange', { sung: 6 });
	const zutons = song('valerie-zutons', 'Valerie', 'The Zutons', 2006, 'cyan');
	const survive = song('survive', 'I Will Survive', 'Gloria Gaynor', 1978, 'lilac');

	// States the prototype's default night never draws.
	const cantSong = song('o-cant', 'Bohemian Rhapsody', 'Queen', 1975, 'cyan', { state: 'cant' });
	const heldSong = song('o-held', 'Dreams', 'Fleetwood Mac', 1977, 'lilac', { state: 'held' });
	// Search's Not ready yet: an online hit, unlit art with a cloud, not on the box yet.
	const onlineSong: SongView = {
		...song('o-online', 'Dancing On My Own', 'Robyn', 2010, 'pink', { state: 'prep' }),
		online: true
	};

	let added = $state<string[]>([]);
	const mine = ['dancing-queen'];
	const open = () => {};
	async function add(id: string) {
		added = [...added, id];
	}
</script>

<div class="c2">
	<div class="rail" data-parity="discover">
		{#each [totalEclipse, livin, shallow, dancing] as s (s.id)}
			<SongCard song={s} layout="tile" onopen={open} onadd={() => {}} />
		{/each}
	</div>
	<div class="rows" data-parity="search/valer">
		{#each [valerie, zutons] as s (s.id)}
			<SongCard song={s} layout="row" query="valer" onopen={open} onadd={() => {}} />
		{/each}
	</div>
	<div class="rows" data-parity="browse/room">
		{#each [shallow, livin, survive] as s (s.id)}
			<SongCard song={s} layout="row" onopen={open} onadd={() => {}} />
		{/each}
	</div>

	<div class="rail" data-states="tile">
		{#each [cantSong, heldSong, dancing, valerie] as s (s.id)}
			<SongCard
				song={s}
				layout="tile"
				added={added.includes(s.id)}
				mine={mine.includes(s.id)}
				onopen={open}
				onadd={add}
			/>
		{/each}
	</div>
	<div class="rows" data-states="row">
		{#each [cantSong, heldSong, dancing, valerie] as s (s.id)}
			<SongCard
				song={s}
				layout="row"
				added={added.includes(s.id)}
				mine={mine.includes(s.id)}
				onopen={open}
				onadd={add}
			/>
		{/each}
	</div>

	<!-- The online card, and a card already added (shown without a tap). -->
	<div class="rows" data-states="online-added">
		<SongCard song={onlineSong} layout="row" onopen={open} onadd={() => {}} />
		<SongCard song={survive} layout="row" added onopen={open} onadd={() => {}} />
	</div>

	<!-- Loading (02 C2): the C16 skeletons stand in for tiles and rows until the songs arrive. -->
	<div data-states="loading">
		<SkeletonTiles count={4} />
		<div class="rows"><SkeletonRows count={3} /></div>
	</div>
</div>

<style>
	.c2 {
		display: grid;
		gap: var(--enc-space-lg);
	}
	[data-states='loading'] {
		display: grid;
		gap: var(--enc-space-md);
	}
	.rail {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-md);
	}
	/* The prototype's list column at 390: one phone less its page gutters. */
	.rows {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--enc-space-2xs);
		max-width: calc(var(--enc-size-phone) - 2 * var(--enc-space-base));
	}
</style>
