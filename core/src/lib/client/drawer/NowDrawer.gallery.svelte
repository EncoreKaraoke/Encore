<!-- C1b in the A-03 gallery (DS-25): the drawer opened at the song card, at The line, at Mine, with an empty line,
  and from a pull-up. The pill is C1's, so a stand-in handle drives the pull. `?c1b=<state>` opens one on load. -->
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
	import { SNAPS } from './snaps';
	import TheLine, { type PlaceholderRow } from './TheLine.svelte';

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

	const states: Record<string, () => void> = {
		'at-song': () => show('song', 'everyone', ROWS),
		'at-line': () => show('line', 'everyone', ROWS),
		'at-mine': () => show('line', 'mine', ROWS),
		empty: () => show('line', 'everyone', [])
	};
	function show(to: 'song' | 'line', view: 'everyone' | 'mine', r: PlaceholderRow[]): void {
		layout.lineView = view;
		rows = r;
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

<NowDrawer bind:open={open} at={at} pull={pull} onclose={() => (open = false)}>
	{#snippet card()}
		<div class="card">
			<b>{ROWS[0]?.title}</b>
			<span>{t.drawer.byline(ROWS[0]?.names ?? '', 'Amy Winehouse')}</span>
		</div>
	{/snippet}
	{#snippet line()}
		<TheLine rows={rows} />
	{/snippet}
	{#snippet room()}
		<Button variant="quiet" block>{t.drawer.roomRow}</Button>
	{/snippet}
</NowDrawer>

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
</style>
