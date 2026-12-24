<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'NGF-005', title: 'Song row with swipe to add', surfaces: ['app'] };
</script>

<script lang="ts">
	// ENC-NGF-005: a list whose first row peeks (touch screens, motion on), one row already in the line, one banned, and
	// the same list offline, where nothing swipes. A tap names the song it would open; the ⋯ opens the song menu.
	// Songs are sample data.
	import { t } from '$lib/copy';
	import { SvelteSet } from 'svelte/reactivity';
	import type { SongView } from '$lib/party/types';
	import EncPopover from '../popover/EncPopover.svelte';
	import SongRow from './SongRow.svelte';

	const COLOURS = ['pink', 'orange', 'cyan', 'lilac'] as const;
	const SONGS = [
		['s1', 'Waterloo', 'ABBA'],
		['s2', 'Dancing Queen', 'ABBA'],
		['s3', 'Gimme! Gimme! Gimme!', 'ABBA'],
		['s4', 'Mamma Mia', 'ABBA']
	].map(([id, title, artist], i) => ({ id: id!, title: title!, artist: artist!, signColour: COLOURS[i % 4]! }));
	const added = new SvelteSet<string>(['s2']);
	const statusOf = (id: string): 'ready' | 'added' | 'banned' =>
		id === 's3' ? 'banned' : added.has(id) ? 'added' : 'ready';
	let opened = $state<string | null>(null);
	let menuFor = $state<HTMLElement | null>(null);
	const close = () => (menuFor = null);
</script>

{#snippet list(offline: boolean)}
	{#each SONGS as s, i (s.id)}
		<SongRow
			song={s as Pick<SongView, 'id' | 'title' | 'artist' | 'signColour'>}
			status={statusOf(s.id)}
			offline={offline}
			peek={!offline && i === 0}
			onopen={(id) => (opened = id)}
			onadd={(id) => void added.add(id)}
			onmore={(el) => (menuFor = el)}
		/>
	{/each}
{/snippet}

<div data-state="rows" data-opened={opened ?? undefined}>{@render list(false)}</div>
<div data-state="rows-offline">{@render list(true)}</div>
<EncPopover open={!!menuFor} anchor={menuFor} label={menuFor?.getAttribute('aria-label') ?? ''} onclose={close}>
	<button type="button" role="menuitem" onclick={close}>{t.song.row.add}</button>
	<button type="button" role="menuitem" onclick={close}>{t.song.saveTo}</button>
</EncPopover>

<style>
	[data-state] {
		margin-bottom: var(--enc-space-lg);
	}
</style>
