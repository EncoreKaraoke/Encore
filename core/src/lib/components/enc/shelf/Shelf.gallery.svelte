<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'C3', title: 'Shelf', surfaces: ['app'] };
</script>

<script lang="ts">
	// Every C3 state (02 C3): the lead crate (host caption, See all, ⋯), a neutral caption, a bare shelf, one row on
	// wide with a repeat from higher up hidden (C-SHELF-03), loading as a rail and as one row, the error line, and an
	// empty shelf, which renders nothing. Song names are sample data, not UI copy.
	import { t } from '$lib/copy';
	import type { SongView } from '$lib/party/types';
	import type { CrateSummary } from '$lib/contract';
	import ShelfMenu from '$lib/client/discover/ShelfMenu.svelte';
	import Host from '../icons/Host.svelte';
	import More from '../icons/More.svelte';
	import Star from '../icons/Star.svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import SongCard from '../song-card/SongCard.svelte';
	import Shelf from './Shelf.svelte';
	import { seenAbove } from './seen';
	import ShelfError from './ShelfError.svelte';

	// As Discover titles them: `t.shelf[id]`; the lead crate's name is the host's (data).
	const TITLE = {
		lead: 'Belters',
		loves: t.shelf['room-loves'].title,
		tonight: t.shelf['sung-tonight'].title,
		last: t.shelf['you-sang-last-time'].title
	};
	// A shelf's caption is the server's (`shelf.caption`), so it is data here.
	const CAPTION = 'Most sung and cheered';
	const COLOURS = ['pink', 'orange', 'cyan', 'lilac'] as const;
	const song = (id: string, title: string, artist: string, i: number): SongView => ({
		id,
		title,
		artist,
		durationSec: 210,
		state: 'ready',
		duet: false,
		signColour: COLOURS[i % 4]!,
		tags: []
	});
	const crate: SongView[] = [
		song('s1', 'Valerie', 'Amy Winehouse', 0),
		song('s2', 'Mr. Brightside', 'The Killers', 1),
		song('s3', 'Dancing Queen', 'ABBA', 2),
		{
			...song('s4', 'Total Eclipse of the Heart', 'Bonnie Tyler', 3),
			state: 'prep',
			tags: [{ label: t.song.tag.prep, variant: 'warn', icon: 'cloud' }]
		},
		song('s5', 'Livin’ on a Prayer', 'Bon Jovi', 4),
		song('s6', 'I Will Survive', 'Gloria Gaynor', 5),
		song('s7', 'Don’t Stop Me Now', 'Queen', 6),
		song('s8', 'Wannabe', 'Spice Girls', 7)
	];
	const loves = [crate[2]!, song('s9', 'Shallow', 'Lady Gaga, Bradley Cooper', 8), crate[0]!, crate[5]!];
	const tonight = [
		song('s10', 'Bohemian Rhapsody', 'Queen', 1),
		crate[1]!,
		song('s11', 'Africa', 'Toto', 2),
		song('s12', 'Toxic', 'Britney Spears', 3),
		song('s13', 'Sweet Caroline', 'Neil Diamond', 0),
		song('s14', 'Hey Ya!', 'OutKast', 1),
		song('s15', 'Jolene', 'Dolly Parton', 2),
		song('s16', 'Respect', 'Aretha Franklin', 3),
		song('s17', 'Mamma Mia', 'ABBA', 0),
		song('s18', 'Africa (Live)', 'Toto', 1)
	];
	// Page order: the lead crate, then the room loves, then tonight's one row (each repeat from above is wide-hidden).
	const seen = seenAbove([{ songs: crate }, { songs: loves }, { songs: tonight }]);
	const added = new SvelteSet<string>();
	let retried = $state(0);
	// The lead crate as the room sends it (fixture data).
	const BELTERS: CrateSummary = {
		id: 'belters',
		name: TITLE.lead,
		phase: null,
		hidden: false,
		order: 0,
		count: 8,
		readyCount: 8,
		readyNow: 7,
		featured: true
	};
</script>

{#snippet card(s: SongView)}
	<SongCard song={s} layout="tile" added={added.has(s.id)} onopen={() => {}} onadd={() => void added.add(s.id)} />
{/snippet}

{#snippet crateMenu()}
	<button type="button" class="menu" aria-haspopup="menu" aria-label={t.discover.shelfMore(TITLE.lead)}>
		<More aria-hidden="true" />
	</button>
{/snippet}

<div data-state="lead-crate">
	<Shelf
		id="featured-crate"
		title={TITLE.lead}
		caption={t.chips.tag.pickedBy('Alex')}
		captionIcon={Star}
		songs={crate}
		seeAllHref="#C3"
		menu={crateMenu}
		layout="rail"
		card={card}
	/>
</div>
<!-- H-10 §3: ⋯ opened, its menu inline under the heading, as Discover's `leadPanel`. -->
<div data-state="lead-crate-menu">
	<Shelf
		id="featured-crate"
		title={TITLE.lead}
		caption={t.chips.tag.pickedBy('Alex')}
		captionIcon={Star}
		songs={crate.slice(0, 4)}
		seeAllHref="#C3"
		menu={crateMenu}
		panel={leadPanel}
		layout="rail"
		card={card}
	/>
</div>
{#snippet leadPanel()}
	<ShelfMenu
		crates={[BELTERS]}
		featuredId={BELTERS.id}
		locked={false}
		offline={false}
		onfeature={() => {}}
		onlocked={() => {}}
		onclose={() => {}}
	/>
{/snippet}
<!-- The lead crate the host picked but didn't feature: the host icon (Discover's `lead.featured`). -->
<div data-state="lead-crate-picked">
	<Shelf
		id="featured-crate"
		title={TITLE.lead}
		caption={t.chips.tag.pickedBy('Alex')}
		captionIcon={Host}
		songs={crate.slice(0, 4)}
		seeAllHref="#C3"
		layout="rail"
		card={card}
	/>
</div>
<div data-state="neutral-caption">
	<Shelf
		id="room-loves"
		title={TITLE.loves}
		caption={CAPTION}
		songs={loves}
		seeAllHref="#C3"
		layout="rail"
		seen={seen[1]}
		card={card}
	/>
</div>
<div data-state="all-repeats">
	<Shelf
		id="you-sang-last-time"
		title={TITLE.last}
		songs={crate.slice(0, 2)}
		layout="rail"
		seen={seen[1]}
		card={card}
	/>
</div>
<div data-state="bare">
	<Shelf id="sung-tonight" title={TITLE.tonight} songs={crate.slice(0, 3)} layout="rail" card={card} />
</div>
<div data-state="one-row">
	<Shelf
		id="sung-tonight"
		title={TITLE.tonight}
		songs={tonight}
		seeAllHref="#C3"
		layout="grid-one-row"
		seen={seen[2]}
		card={card}
	/>
</div>
<div data-state="loading-rail">
	<Shelf id="room-loves" title={TITLE.loves} songs={[]} loading layout="rail" card={card} />
</div>
<div data-state="loading-one-row">
	<Shelf id="room-loves" title={TITLE.loves} songs={[]} loading layout="grid-one-row" card={card} />
</div>
<!-- Try again reloads the shelves on Discover; here it only counts, for the probe. -->
<div data-state="error" data-retried={retried}><ShelfError onretry={() => retried++} /></div>
<div data-state="empty"><Shelf id="sung-tonight" title={TITLE.tonight} songs={[]} layout="rail" card={card} /></div>

<style>
	/* Discover's column pads by space.base, which the rail bleeds into; the frame pads by space.md. */
	[data-state] {
		margin-bottom: var(--enc-space-lg);
		padding-inline: calc(var(--enc-space-base) - var(--enc-space-md));
	}
	.menu {
		appearance: none;
		width: var(--enc-size-tap-min);
		height: var(--enc-size-tap-min);
		display: grid;
		place-items: center;
		border: 0;
		background: transparent;
		color: var(--enc-color-text-primary);
		cursor: pointer;
	}
	.menu :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
</style>
