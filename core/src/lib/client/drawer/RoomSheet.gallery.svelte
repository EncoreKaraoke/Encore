<!-- C1f in the A-03 gallery (DS-25): the Room row as a guest, as the host and with setup to fix, and the Room sheet
  with no host (Take host is a button, as PartyRoom passes it), you as host, another (quiet) host, setup to fix, End
  the night locked, nothing waiting, offline, and wide with Close for its ‹.
  `?c1f=<state>` opens a sheet state on load. The rows' links are held here so the gallery stays put. -->
<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'C1f', title: 'RoomRow and RoomSheet', surfaces: ['app'] };
</script>

<script lang="ts">
	import { onMount, type ComponentProps } from 'svelte';
	import { page } from '$app/state';
	import type { PersonView } from '$lib/party/types';
	import { t } from '$lib/copy';
	import { Button } from '$lib/components/ui/button';
	import RoomRow from './RoomRow.svelte';
	import RoomSheet from './RoomSheet.svelte';

	type Sheet = Omit<
		ComponentProps<typeof RoomSheet>,
		'open' | 'onback' | 'onclose' | 'onendnight' | 'onlastsong' | 'onlocked'
	>;
	// Fixture data, not copy: the demo night's host (the rows read only the names).
	const ALEX = { name: 'Alex', firstName: 'Alex' } as PersonView;
	const sheets: Record<string, Sheet> = {
		'sheet-none': { host: { kind: 'none' }, locks: 0, warnCount: 0, waiting: 2 },
		'sheet-host': { host: { kind: 'me' }, locks: 2, warnCount: 0, waiting: 2 },
		'sheet-other': { host: { kind: 'other', name: 'Alex', quiet: true }, locks: 1, warnCount: 0, waiting: 2 },
		'sheet-fix': { host: { kind: 'me' }, locks: 0, warnCount: 2, waiting: 2 },
		'sheet-locked': {
			host: { kind: 'other', name: 'Alex', quiet: false },
			locks: 3,
			warnCount: 0,
			waiting: 2,
			endLock: { by: ALEX }
		},
		'sheet-empty': { host: { kind: 'none' }, locks: 0, warnCount: 0, waiting: 0 },
		// H-09 §5: End now and One more song wait, saying why.
		'sheet-offline': { host: { kind: 'me' }, locks: 0, warnCount: 0, waiting: 2, offline: true },
		// Wide has no drawer under the sheet, so its ‹ is Close (PartyRoom).
		'sheet-wide-close': { host: { kind: 'me' }, locks: 0, warnCount: 0, waiting: 2, backLabel: t.state.close }
	};

	let open = $state<string | null>(null);
	const hold = (e: MouseEvent) => e.preventDefault();
	const done = () => new Promise<void>((r) => setTimeout(r, 300));

	onMount(() => {
		const want = page.url.searchParams.get('c1f');
		if (want && sheets[want]) open = want;
	});
</script>

<div class="c1f" data-c1f>
	<div class="rows">
		<RoomRow isHost={false} warnCount={0} onopen={() => (open = 'sheet-none')} />
		<RoomRow isHost={true} warnCount={0} onopen={() => (open = 'sheet-host')} />
		<RoomRow isHost={true} warnCount={2} onopen={() => (open = 'sheet-fix')} />
	</div>
	<div class="open">
		{#each Object.keys(sheets) as id (id)}
			<Button variant="secondary" size="tap" onclick={() => (open = id)} data-open={id}>{id}</Button>
		{/each}
	</div>
</div>

{#each Object.entries(sheets) as [id, p] (id)}
	<RoomSheet
		open={open === id}
		{...p}
		onback={() => (open = null)}
		onclose={() => (open = null)}
		onendnight={done}
		onlastsong={done}
		onlocked={() => {}}
		onnavigate={hold}
		ontakehost={() => (open = null)}
	/>
{/each}

<style>
	.c1f,
	.rows {
		display: grid;
		gap: var(--enc-space-sm);
	}
	.open {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-sm);
	}
</style>
