<!-- C-14 Add songs to a crate in the A-03 gallery, opened from a trigger per state, on a held API (no box): the history
  list, search, a save that fails, the crate locked, the crate gone, offline, a first night with no history, shelves
  that fail to load, and a search that fails. `?c14=<state>` opens one on load; what the held writes saw is on [data-c14-calls]. -->
<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'AddSongsSheet', title: 'Add songs to a crate (C-14)', surfaces: ['app'] };
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { signColourOf, type Shelf, type Song } from '$lib/party/phone-view';
	import { Button } from '$lib/components/ui/button';
	import EncToaster from '$lib/components/enc/toast/EncToaster.svelte';
	import { TOAST_WORDS } from '$lib/copy/kit';
	import { setRoomStatus } from '$lib/components/enc/room-status';
	import AddSongsSheet from './AddSongsSheet.svelte';
	import type { AddSongsApi } from './add-songs';

	// Fixture data, not copy: party.js's songs, Belters' 7 among them (C-14 AT-05).
	const song = (id: string, title: string, artist: string, state: Song['state'] = 'ready'): Song => ({
		id,
		title,
		artist,
		durationSec: 200,
		state,
		duet: false,
		hasGuide: false,
		signColour: signColourOf(id)
	});
	const SONGS: Song[] = [
		song('dancing-queen', 'Dancing Queen', 'ABBA'),
		song('valerie', 'Valerie', 'Amy Winehouse'),
		song('take-on-me', 'Take On Me', 'a-ha'),
		song('jolene', 'Jolene', 'Dolly Parton'),
		song('mr-brightside', 'Mr Brightside', 'The Killers'),
		song('shallow', 'Shallow', 'Lady Gaga & Bradley Cooper'),
		song('wonderwall', 'Wonderwall', 'Oasis', 'prep'),
		song('africa', 'Africa', 'Toto', 'cant'),
		song('dont-stop', "Don't Stop Me Now", 'Queen'),
		song('i-will-survive', 'I Will Survive', 'Gloria Gaynor', 'held'),
		song('sweet-caroline', 'Sweet Caroline', 'Neil Diamond'),
		song('livin-prayer', "Livin' on a Prayer", 'Bon Jovi'),
		song('total-eclipse', 'Total Eclipse of the Heart', 'Bonnie Tyler'),
		song('bohemian', 'Bohemian Rhapsody', 'Queen'),
		song('dancing-dark', 'Dancing in the Dark', 'Bruce Springsteen'),
		song('girls', 'Girls Just Want to Have Fun', 'Cyndi Lauper'),
		song('hey-jude', 'Hey Jude', 'The Beatles'),
		song('9-to-5', '9 to 5', 'Dolly Parton'),
		song('rolling', 'Rolling in the Deep', 'Adele'),
		song('wannabe', 'Wannabe', 'Spice Girls')
	];
	// Sixty more, found only by searching "Filler", so a test can tick past one add-many's 50.
	SONGS.push(
		...Array.from({ length: 60 }, (_, i) => song(`fill-${i}`, `Filler ${String(i).padStart(2, '0')}`, 'Fixture'))
	);
	// The online part's: songs the box would fetch, so they need prep.
	const ONLINE: Song[] = [song('on-dancing-own', 'Dancing On My Own', 'Robyn', 'prep')];
	// Belters holds 7, three of them on tonight's shelves, so the list leaves them out.
	const BELTERS = {
		id: 'belters',
		name: 'Belters',
		songIds: ['bohemian', 'hey-jude', 'wannabe', 'valerie', 'jolene', 'rolling', 'sweet-caroline']
	};
	const shelf = (id: Shelf['id'], songs: Song[]): Shelf => ({ id, title: `shelf.${id}.title`, songs, seeAll: true });
	const has = (s: Song, q: string) => `${s.title} ${s.artist}`.toLowerCase().includes(q.toLowerCase());
	const SHELVES: Shelf[] = [shelf('room-loves', SONGS.slice(0, 10)), shelf('sung-tonight', SONGS.slice(5, 20))];

	type View = {
		add?: 'failed' | 'locked' | 'not_found';
		offline?: boolean;
		empty?: boolean;
		searchFails?: boolean;
		shelvesFail?: boolean;
	};
	const STATES: Record<string, View> = {
		default: {},
		'save-fails': { add: 'failed' },
		locked: { add: 'locked' },
		// The crate was deleted elsewhere: the sheet closes for the page to explain, as locked.
		'crate-gone': { add: 'not_found' },
		offline: { offline: true },
		'first-night': { empty: true },
		'shelves-fail': { shelvesFail: true },
		'search-fails': { searchFails: true }
	};

	let open = $state<string | null>(null);
	let calls = $state<{ add: string[][]; undo: string[]; fail: string[] }>({ add: [], undo: [], fail: [] });
	// The gallery has no socket; its toast's Undo is shown as it is online (S-05 §6 disables it otherwise).
	setRoomStatus({
		connection: 'online',
		get offline() {
			return navigator.onLine === false;
		},
		onStage: null,
		isHost: false,
		nameOf: () => undefined
	});
	onMount(() => {
		const want = page.url.searchParams.get('c14');
		if (want && STATES[want]) open = want;
	});

	function apiFor(v: View): AddSongsApi {
		return {
			shelves: async () => (v.shelvesFail ? null : v.empty ? [] : SHELVES),
			online: async (q) => (v.searchFails ? null : ONLINE.filter((s) => has(s, q))),
			search: async (q) => {
				if (v.searchFails) return null;
				return {
					part: 'library' as const,
					q,
					ready: SONGS.filter((s) => s.state !== 'cant' && has(s, q)),
					cant: SONGS.filter((s) => s.state === 'cant' && has(s, q)),
					total: SONGS.filter((s) => has(s, q)).length
				};
			},
			add: async (_id, ids) => {
				calls.add = [...calls.add, ids];
				if (v.add) return { ok: false, code: v.add };
				return { ok: true, undo: `undo-${calls.add.length}` };
			},
			undo: async (_id, token) => {
				calls.undo = [...calls.undo, token];
				return null;
			}
		};
	}
</script>

<div class="open" data-c14>
	{#each Object.keys(STATES) as id (id)}
		<Button variant="secondary" size="tap" onclick={() => (open = id)} data-open={id}>{id}</Button>
	{/each}
	<span data-c14-calls={JSON.stringify(calls)} hidden></span>
</div>

{#each Object.entries(STATES) as [id, v] (id)}
	{#if open === id}
		<AddSongsSheet
			crate={BELTERS}
			offline={!!v.offline}
			api={apiFor(v)}
			onclose={() => (open = null)}
			onfail={(code) => (calls.fail = [...calls.fail, code])}
		/>
	{/if}
{/each}
<EncToaster words={TOAST_WORDS} />

<style>
	.open {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-xs);
	}
</style>
