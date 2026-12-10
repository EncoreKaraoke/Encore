<!-- C1b in the A-03 gallery (DS-25): the drawer (the side panel on wide) opened at the song card, at The line, at
  Mine, with an empty line, with the line's locked, offline and TV-down notes, and from a pull-up. The pill is C1's, so a stand-in handle drives the pull. `?c1b=<state>` opens one on load. -->
<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'C1b', title: 'Drawer and side panel', surfaces: ['app'] };
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { Button } from '$lib/components/ui/button';
	import { PullUp } from '$lib/components/enc/sheet/useSheetDrag.svelte';
	import { layout } from '$lib/client/layout.svelte';
	import { t } from '$lib/copy';
	import NowDrawer from './NowDrawer.svelte';
	import SidePanel from './SidePanel.svelte';
	import { SNAPS } from './snaps';
	import TheLine from './TheLine.svelte';

	/** The gallery's stand-in for a C6 row: the drawer's snaps and the toggle are what C1b shows here. */
	interface PlaceholderRow {
		id: string;
		place: number;
		title: string;
		names: string;
		mine: boolean;
	}

	// Fixture data, not copy: the demo night's line.
	const SONGS = ['Valerie', 'Mr Brightside', 'Shallow', 'Dancing Queen', 'Africa', 'Wonderwall', 'Toxic', 'Zombie'];
	const NAMES = ['Theo', 'Priya', 'You', 'Sam', 'Mina', 'You', 'Alex', 'Jo'];
	const ROWS: PlaceholderRow[] = SONGS.map((title, i) => ({
		id: `t${i}`,
		place: i + 1,
		title,
		names: NAMES[i] ?? '',
		mine: NAMES[i] === 'You'
	}));

	let open = $state(false);
	let at = $state<'song' | 'line'>('song');
	let rows = $state(ROWS);
	// The line's head notes PartyLine passes: the host's lock, offline, the TV down (C-ROW-06).
	type Note = { lockedBy?: string; offline?: boolean; tvDown?: boolean };
	let note = $state<Note>({});

	const states: Record<string, () => void> = {
		'at-song': () => show('song', 'everyone', ROWS),
		'at-line': () => show('line', 'everyone', ROWS),
		'at-mine': () => show('line', 'mine', ROWS),
		empty: () => show('line', 'everyone', []),
		'at-line-locked': () => show('line', 'everyone', ROWS, { lockedBy: 'Alex' }),
		'at-line-offline': () => show('line', 'everyone', ROWS, { offline: true }),
		'at-line-tv': () => show('line', 'everyone', ROWS, { tvDown: true })
	};
	function show(to: 'song' | 'line', view: 'everyone' | 'mine', r: PlaceholderRow[], n: Note = {}): void {
		layout.lineView = view;
		rows = r;
		note = n;
		at = to;
		open = true;
	}

	const pull = new PullUp(
		() => SNAPS[0] * window.innerHeight,
		() => show('song', 'everyone', ROWS)
	);

	onMount(() => {
		const want = page.url.searchParams.get('c1b');
		if (want && states[want]) states[want]();
	});
</script>

<div class="c1b" data-c1b>
	{#each Object.entries(states) as [id, go] (id)}
		<Button variant="secondary" size="tap" onclick={go} data-open={id}>{id}</Button>
	{/each}
	<div
		class="pill"
		role="presentation"
		data-pull
		onpointerdown={pull.down}
		onpointermove={pull.move}
		onpointerup={pull.up}
		onpointercancel={pull.up}
	>
		<Button variant="secondary" block onclick={() => show('song', 'everyone', ROWS)}>{t.nowbar.handleAria}</Button>
	</div>
</div>

<!-- As the shell mounts them: the side panel on wide, the bottom-sheet drawer otherwise (C-DRW-03). -->
{#if layout.size === 'wide'}
	<SidePanel open={open} at={at} onclose={() => (open = false)} card={card} line={line} room={room} />
{:else}
	<NowDrawer bind:open={open} at={at} pull={pull} onclose={() => (open = false)} card={card} line={line} room={room} />
{/if}

{#snippet card()}
	<div class="card">
		<b>{ROWS[0]?.title}</b>
		<span>{t.drawer.byline(ROWS[0]?.names ?? '', 'Amy Winehouse')}</span>
	</div>
{/snippet}
{#snippet line()}
	{@const shown = layout.lineView === 'mine' ? rows.filter((r) => r.mine) : rows}
	<TheLine
		mineCount={rows.filter((r) => r.mine).length}
		lockedBy={note.lockedBy ?? null}
		onlocked={() => {}}
		offline={note.offline}
		tvDown={note.tvDown}
	>
		{#if shown.length}
			<ol class="rows">
				{#each shown as r (r.id)}
					<li class="row" data-mine={r.mine ? '' : undefined} aria-label={t.line.rowLabel(r.title, r.names)}>
						<span class="place">{r.place}</span>
						<span class="text"><b>{r.title}</b><span>{r.names}</span></span>
					</li>
				{/each}
			</ol>
		{:else}
			<p class="empty">{layout.lineView === 'mine' ? t.line.mineEmpty : t.line.empty}</p>
		{/if}
	</TheLine>
{/snippet}
{#snippet room()}
	<Button variant="quiet" block>{t.drawer.roomRow}</Button>
{/snippet}

<style>
	.c1b {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-sm);
	}
	.pill {
		flex-basis: 100%;
		touch-action: none;
	}
	.card {
		display: grid;
		gap: var(--enc-space-3xs);
		padding: var(--enc-space-md);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-secondary);
	}
	.card b {
		color: var(--enc-color-text-primary);
		font-size: var(--enc-font-size-phone-title);
	}
	.rows {
		display: grid;
		gap: var(--enc-space-2xs);
		padding: 0;
		list-style: none;
	}
	.row {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
		padding: var(--enc-space-2xs) var(--enc-space-sm);
		border: var(--enc-border-hairline) solid transparent;
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-base);
	}
	.row[data-mine] {
		background: var(--enc-color-surface-raised);
		border-color: var(--enc-color-border-strong);
	}
	.place {
		flex: none;
		width: var(--enc-size-avatar);
		text-align: center;
		color: var(--enc-color-text-secondary);
	}
	.text {
		display: grid;
		min-width: 0;
	}
	.empty {
		padding: var(--enc-space-xl);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-sunken);
		color: var(--enc-color-text-secondary);
	}
</style>
