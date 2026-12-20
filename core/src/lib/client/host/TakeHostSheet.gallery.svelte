<!-- C-22 Take host in the A-03 gallery (DS-25): no host, someone else (with locks and with none), you, offline, a Take
  host that loses to someone else (409), and a Take host or an Ask that fails. `?c22=<state>` opens one on load. The writes are held here, so the
  gallery reaches no box. -->
<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'TakeHostSheet', title: 'Take host (C-22)', surfaces: ['app'] };
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import type { HostState } from '$lib/party/phone-view';
	import { Button } from '$lib/components/ui/button';
	import EncToaster from '$lib/components/enc/toast/EncToaster.svelte';
	import { TOAST_WORDS } from '$lib/copy/kit';
	import TakeHostSheet from './TakeHostSheet.svelte';
	import type { TakeOutcome } from './take-host';

	// Fixture people, not copy: the demo night's host and the phone looking.
	const NAMES: Record<string, string> = { 's-alex': 'Alex', 's-sam': 'Sam' };
	const since = '2026-12-05T22:35:00';
	const alex = (locks: HostState['locks']): HostState => ({ by: { singerId: 's-alex' }, since, locks, all: false });
	type State = { host: HostState | null; offline?: boolean; take?: TakeOutcome['kind']; askFails?: boolean };
	const STATES: Record<string, State> = {
		none: { host: null },
		other: { host: alex(['skip']) },
		'other-open': { host: alex([]) },
		you: { host: { by: { singerId: 's-sam' }, since, locks: [], all: false } },
		offline: { host: null, offline: true },
		taken: { host: null, take: 'taken' },
		// C-22 §80: the couldn't-save toast, and the button back at rest.
		'take-fails': { host: null, take: 'failed' },
		'ask-fails': { host: alex(['skip']), askFails: true }
	};
	const wait = () => new Promise<void>((r) => setTimeout(r, 600));
	const take =
		(kind: TakeOutcome['kind'] = 'took') =>
		async (): Promise<TakeOutcome> => {
			await wait();
			if (kind === 'failed') return { kind: 'failed' };
			return kind === 'taken'
				? { kind: 'taken', hostId: 's-alex' }
				: { kind: 'took', host: { by: { singerId: 's-sam' }, since, locks: [], all: false } };
		};
	const ask = (fails?: boolean) => async () => {
		await wait();
		return fails ? ('failed' as const) : ('asked' as const);
	};

	let open = $state<string | null>(null);
	onMount(() => {
		const want = page.url.searchParams.get('c22');
		if (want && STATES[want]) open = want;
	});
</script>

<div class="open" data-c22>
	{#each Object.keys(STATES) as id (id)}
		<Button variant="secondary" size="tap" onclick={() => (open = id)} data-open={id}>{id}</Button>
	{/each}
</div>

{#each Object.entries(STATES) as [id, s] (id)}
	{#if open === id}
		<TakeHostSheet
			open={true}
			host={s.host}
			meId="s-sam"
			nameOf={(singerId) => NAMES[singerId] ?? ''}
			graceMinutes={5}
			offline={!!s.offline}
			onclose={() => (open = null)}
			ontook={() => (open = null)}
			onopencontrols={() => (open = null)}
			onundone={() => {}}
			take={take(s.take)}
			ask={ask(s.askFails)}
			undo={async () => true}
		/>
	{/if}
{/each}
<!-- The (client) shell's toaster, so Take host's toast and Undo show here as they will on the page. -->
<EncToaster words={TOAST_WORDS} />

<style>
	.open {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-xs);
	}
</style>
