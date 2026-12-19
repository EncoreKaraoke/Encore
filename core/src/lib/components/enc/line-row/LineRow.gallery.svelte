<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';
	export const meta: SectionMeta = { id: 'C6', title: 'Line row', surfaces: ['app'] };
</script>

<script lang="ts">
	import type { Capability, ListItemView, LockView, PersonView, SongView, TurnView } from '$lib/party/types';
	import { t } from '$lib/copy';
	import { LINE_ROW_WORDS } from '$lib/copy/kit';
	import Heart from '../icons/Heart.svelte';
	import People from '../icons/People.svelte';
	import Restart from '../icons/Restart.svelte';
	import LineRow from './LineRow.svelte';
	import type { RowMenuItem } from './RowMenu.svelte';

	// Gallery fixtures: people, songs and the playlist name are sample data.
	const person = (id: string, name: string, slot: PersonView['slot'], host = false): PersonView => ({
		id,
		name,
		firstName: name,
		slot,
		here: true,
		away: false,
		isHost: host,
		joinedAt: '2026-12-04T20:00:00Z',
		sungTonight: 1
	});
	const sam = person('p-sam', 'Sam', 1);
	const priya = person('p-priya', 'Priya', 4);
	const mina = person('p-mina', 'Mina', 6);
	const alex = person('p-alex', 'Alex', 3, true);
	const song = (id: string, title: string, artist: string, signColour: SongView['signColour']): SongView => ({
		id,
		title,
		artist,
		durationSec: 210,
		state: 'ready',
		duet: false,
		signColour,
		tags: []
	});
	const songs = [
		song('s1', 'Dancing Queen', 'ABBA', 'pink'),
		song('s2', "Don't Stop Me Now", 'Queen', 'cyan'),
		song('s3', 'Mr. Brightside', 'The Killers', 'orange'),
		song('s4', 'Bohemian Rhapsody, the full seven minute version', 'Queen', 'lilac')
	];
	const turn = (
		id: string,
		place: number | null,
		s: SongView,
		singer: PersonView,
		o: Partial<TurnView> = {}
	): TurnView => ({
		id,
		place,
		singer,
		partner: null,
		song: s,
		status: 'queued',
		mine: singer === sam,
		etaMin: null,
		...o
	});
	const lock: LockView = { by: alex };
	const all = (c: Capability) => ({ reorder: c, remove: c, playNext: c, removePerson: c });
	const host = all('yes');
	const noop = () => {};

	let everyone = $state([
		turn('t1', 1, songs[0]!, priya),
		turn('t2', 2, songs[1]!, sam, { partner: mina }),
		turn('t3', 3, songs[3]!, mina)
	]);
	const move = (id: string, to: number) => {
		const from = everyone.findIndex((x) => x.id === id);
		const next = [...everyone];
		const [row] = next.splice(from, 1);
		next.splice(to, 0, row!);
		everyone = next.map((x, i) => ({ ...x, place: i + 1 }));
	};
	const mine = [turn('m1', 2, songs[2]!, sam), turn('m2', null, songs[0]!, sam)];
	const failed = turn('f1', null, songs[1]!, sam, { status: 'failed' });
	const items: ListItemView[] = songs.slice(0, 3).map((s, i) => ({ id: `i${i}`, place: i + 1, song: s }));
	const playlist = 'Road trip';
	const crate = '90s bangers';

	const mineItems = (): RowMenuItem[] => [
		{ label: t.line.menuSwap, icon: Restart, onselect: noop },
		{ label: t.song.saveTo, icon: Heart, onselect: noop },
		{ label: t.line.menuLater, icon: People, onselect: noop }
	];
	const personItems = (row: TurnView): RowMenuItem[] => [
		{ label: t.line.menuRemovePerson(row.singer.firstName), icon: People, apart: true, onselect: noop }
	];
</script>

<div class="states">
	<div data-state-name="everyone" class="qlist">
		{#each everyone as row, i (row.id)}
			<LineRow
				words={LINE_ROW_WORDS}
				turn={row}
				me={sam.id}
				context="everyone"
				can={host}
				grips
				index={i}
				count={everyone.length}
				onmove={move}
				onremove={noop}
				onplaynext={noop}
				onmenu={personItems}
			/>
		{/each}
	</div>

	<div data-state-name="mine" class="qlist">
		{#each mine as row, i (row.id)}
			<LineRow
				words={LINE_ROW_WORDS}
				turn={row}
				context="mine"
				can={{ reorder: 'yes', remove: 'yes', playNext: 'none', removePerson: 'none' }}
				laterLabel={i === 0 ? t.line.mineAbout(8) : t.line.mineNextRound(25)}
				index={i}
				count={mine.length + 1}
				onmove={noop}
				onremove={noop}
				onmenu={mineItems}
			/>
		{/each}
		<LineRow
			words={LINE_ROW_WORDS}
			turn={failed}
			context="mine"
			can={{ reorder: 'yes', remove: 'yes', playNext: 'none', removePerson: 'none' }}
			index={2}
			count={3}
			onmove={noop}
			onremove={noop}
			onswap={noop}
			onretry={noop}
		/>
	</div>

	<div data-state-name="picking" class="qlist">
		<LineRow
			words={LINE_ROW_WORDS}
			turn={turn('p1', 2, songs[2]!, priya, { status: 'picking' })}
			context="everyone"
			can={host}
			grips
			index={1}
			count={3}
			onmove={noop}
			onremove={noop}
			onplaynext={noop}
		/>
	</div>

	<div data-state-name="locked" class="qlist">
		<LineRow
			words={LINE_ROW_WORDS}
			turn={turn('l1', 1, songs[0]!, priya)}
			context="everyone"
			can={{ reorder: 'locked', remove: 'locked', playNext: 'locked', removePerson: 'none' }}
			index={0}
			count={2}
			onmove={noop}
			onremove={noop}
		/>
		<LineRow
			words={LINE_ROW_WORDS}
			turn={turn('l2', 2, songs[2]!, sam)}
			me={sam.id}
			context="mine"
			can={{ reorder: 'locked', remove: 'yes', playNext: 'none', removePerson: 'none' }}
			lock={lock}
			index={1}
			count={2}
			onmove={noop}
			onremove={noop}
		/>
	</div>

	<div data-state-name="offline" class="qlist">
		<LineRow
			words={LINE_ROW_WORDS}
			turn={turn('o1', 1, songs[1]!, priya)}
			context="everyone"
			can={all('offline')}
			index={0}
			count={2}
			onmove={noop}
			onremove={noop}
		/>
		<LineRow
			words={LINE_ROW_WORDS}
			turn={turn('o2', 2, songs[2]!, sam)}
			context="mine"
			can={{ reorder: 'offline', remove: 'yes', playNext: 'none', removePerson: 'none' }}
			laterLabel={t.line.offlineMine}
			index={1}
			count={2}
			onmove={noop}
			onremove={noop}
		/>
	</div>

	<div data-state-name="playlist" class="qlist">
		{#each items as item, i (item.id)}
			<LineRow
				words={LINE_ROW_WORDS}
				turn={item}
				context="playlist"
				can={{ reorder: 'yes', remove: 'yes', playNext: 'none', removePerson: 'none' }}
				listName={playlist}
				index={i}
				count={items.length}
				onmove={noop}
				onremove={noop}
			/>
		{/each}
	</div>

	<!-- A song gone from the box: struck through, unlit art, and ⋯ offers only Remove (02 C-ROW, :636). -->
	<div data-state-name="playlist-gone" class="qlist">
		<LineRow
			words={LINE_ROW_WORDS}
			turn={{ id: 'ig', place: 1, song: songs[3]! }}
			context="playlist"
			can={{ reorder: 'yes', remove: 'yes', playNext: 'none', removePerson: 'none' }}
			listName={playlist}
			gone
			index={0}
			count={1}
			onmove={noop}
			onremove={noop}
		/>
	</div>

	<!-- G-13's crate, as CrateEditor lists it. -->
	<div data-state-name="crate" class="qlist">
		{#each items as item, i (item.id)}
			<LineRow
				words={LINE_ROW_WORDS}
				turn={item}
				context="crate"
				can={{ reorder: 'yes', remove: 'yes', playNext: 'none', removePerson: 'none' }}
				listName={crate}
				index={i}
				count={items.length}
				onmove={noop}
				onremove={noop}
			/>
		{/each}
	</div>

	<!-- D-12: nothing can make songs now, so your held row offers Pick another. -->
	<div data-state-name="mine-held" class="qlist">
		<LineRow
			words={LINE_ROW_WORDS}
			turn={turn('h1', 2, songs[2]!, sam, { status: 'held' })}
			context="mine"
			can={{ reorder: 'yes', remove: 'yes', playNext: 'none', removePerson: 'none' }}
			index={0}
			count={1}
			onmove={noop}
			onremove={noop}
			onswap={noop}
		/>
	</div>
</div>

<style>
	.states {
		display: grid;
		gap: var(--enc-space-xl);
	}
	/* G-20: a swiped row is clipped to the list. */
	.qlist {
		display: grid;
		gap: var(--enc-space-2xs);
		overflow-x: clip;
		overflow-clip-margin: var(--enc-space-2xs);
	}
	.qlist :global(hr) {
		width: 100%;
		margin: var(--enc-space-3xs) 0;
		border: 0;
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
</style>
