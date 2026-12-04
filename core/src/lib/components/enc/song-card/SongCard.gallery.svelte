<!-- C2 in the A-03 gallery (DS-25). The first groups are the parity fixtures (QA-04): the prototype's own songs, with
  its colours and tags, each group cropped against the prototype route it names. Then every other state 02 C2 lists. -->
<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'C2', title: 'Song card', surfaces: ['app'] };
</script>

<script lang="ts">
	import { t } from '$lib/copy';
	import type { SongView, TagView } from '$lib/party/types';
	import SkeletonRows from '$lib/components/enc/loading/SkeletonRows.svelte';
	import SkeletonTiles from '$lib/components/enc/loading/SkeletonTiles.svelte';
	import SongCard from './SongCard.svelte';

	const tag = t.song.tag;
	const prep: TagView = { label: tag.prep, variant: 'warn', icon: 'cloud' };
	const cant: TagView = { label: tag.cant, variant: 'no', icon: 'alert' };
	const held: TagView = { label: tag.held, variant: 'info', icon: 'pause' };
	const duet: TagView = { label: tag.duet, variant: 'neutral', icon: 'duet' };
	const sung = (n: number): TagView => ({ label: tag.sung(n), variant: 'neutral' });

	// party.js / data.js at ui-polish-3: id, title, artist, year, colour and tags as the prototype draws them.
	const song = (
		id: string,
		title: string,
		artist: string,
		year: number,
		signColour: SongView['signColour'],
		tags: TagView[] = [],
		extra: Partial<SongView> = {}
	): SongView => ({
		id,
		title,
		artist,
		year,
		signColour,
		tags,
		durationSec: 200,
		state: 'ready',
		duet: false,
		...extra
	});

	const totalEclipse = song('total-eclipse', 'Total Eclipse of the Heart', 'Bonnie Tyler', 1983, 'pink', [sung(3)]);
	const livin = song('livin-prayer', "Livin' on a Prayer", 'Bon Jovi', 1986, 'orange', [prep], { state: 'prep' });
	const shallow = song('shallow', 'Shallow', 'Lady Gaga & Bradley Cooper', 2018, 'lilac', [duet, sung(3)], {
		duet: true
	});
	const dancing = song('dancing-queen', 'Dancing Queen', 'ABBA', 1976, 'pink', [sung(5)]);
	const valerie = song('valerie', 'Valerie', 'Amy Winehouse', 2007, 'orange', [sung(6)]);
	const zutons = song('valerie-zutons', 'Valerie', 'The Zutons', 2006, 'cyan');
	const survive = song('survive', 'I Will Survive', 'Gloria Gaynor', 1978, 'lilac');

	// States the prototype's default night never draws.
	const cantSong = song('o-cant', 'Bohemian Rhapsody', 'Queen', 1975, 'cyan', [cant], { state: 'cant' });
	const heldSong = song('o-held', 'Dreams', 'Fleetwood Mac', 1977, 'lilac', [held], { state: 'held' });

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
			<SongCard song={s} layout="row" showYear query="valer" onopen={open} onadd={() => {}} />
		{/each}
	</div>
	<div class="rows" data-parity="browse/room">
		{#each [shallow, livin, survive] as s (s.id)}
			<SongCard song={s} layout="row" showYear onopen={open} onadd={() => {}} />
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
				showYear
				added={added.includes(s.id)}
				mine={mine.includes(s.id)}
				onopen={open}
				onadd={add}
			/>
		{/each}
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
