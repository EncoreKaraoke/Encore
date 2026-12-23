<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'NG-F-row', title: 'Next-gen song row', surfaces: ['app'] };
</script>

<script lang="ts">
	// ENC-NGF-005 (rules.md NG-059, NG-060): search results as flat rows that swipe right to add, one banned, and the
	// same rows offline. Gallery only until Search uses them. Song names are sample data; `data-*` record what the
	// rows asked for.
	import { SONG_ROW_WORDS as words } from '$lib/copy/kit';
	import type { SongView } from '$lib/party/types';
	import { SvelteSet } from 'svelte/reactivity';
	import SongRow from './SongRow.svelte';

	const COLOURS = ['pink', 'orange', 'cyan', 'lilac'] as const;
	const rows = [
		['s1', 'Dancing Queen', 'ABBA · sung 2× tonight'],
		['s2', 'Waterloo', 'ABBA'],
		['s3', 'Mamma Mia', 'ABBA'],
		['s4', 'Take a Chance on Me', 'ABBA'],
		['s5', 'SOS', 'ABBA'],
		['s6', 'Fernando', 'ABBA · about 2 min to make']
	].map(([id, title, sub], i) => {
		const song: Pick<SongView, 'id' | 'title' | 'signColour'> = { id: id!, title: title!, signColour: COLOURS[i % 4]! };
		return { song, sub: sub! };
	});
	const BANNED = 's5';
	const added = new SvelteSet<string>();
	let opened = $state('');
	let more = $state('');
</script>

<div class="screen" data-part="list" data-added={[...added].join(' ')} data-opened={opened} data-more={more}>
	<div class="rows">
		{#each rows as r, i (r.song.id)}
			<SongRow
				song={r.song}
				sub={r.sub}
				words={words}
				status={r.song.id === BANNED ? 'banned' : added.has(r.song.id) ? 'inline' : 'ready'}
				peek={i === 0}
				onopen={() => (opened = r.song.id)}
				onadd={() => void added.add(r.song.id)}
				onmore={() => (more = r.song.id)}
			/>
		{/each}
	</div>
</div>
<div class="screen" data-part="offline">
	<div class="rows">
		{#each rows.slice(1, 4) as r (r.song.id)}
			<SongRow song={r.song} sub={r.sub} words={words} offline onopen={() => {}} onadd={() => {}} onmore={() => {}} />
		{/each}
	</div>
</div>

<style>
	.screen {
		margin: 0 calc(-1 * var(--enc-space-md)) var(--enc-space-lg);
		overflow-x: clip;
	}
</style>
