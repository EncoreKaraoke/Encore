<!-- C-25 Become host? in the A-03 gallery (DS-25): the invite with a lock and with none, 30 s left, expired, offline,
  and the answers the server refuses: expired (410), void and failed. `?c25=<state>` opens one on load. The clock stops at 1:42 left and the
  answers are held here, so the gallery reaches no box. -->
<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'BecomeHostSheet', title: 'Become host? (C-25)', surfaces: ['app'] };
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import type { PersonView } from '$lib/party/types';
	import { Button } from '$lib/components/ui/button';
	import EncToaster from '$lib/components/enc/toast/EncToaster.svelte';
	import { TOAST_WORDS } from '$lib/copy/kit';
	import BecomeHostSheet from './BecomeHostSheet.svelte';
	import type { InviteOutcome } from './become-host';

	// Fixture data, not copy: the demo night's host, handing host over.
	const ALEX = { name: 'Alex', firstName: 'Alex', slot: 2, isHost: true } as PersonView;
	const NOW = Date.parse('2026-12-05T22:40:00Z');
	const invite = (leftSec: number) => ({ id: 'inv-1', expiresAt: new Date(NOW + leftSec * 1000).toISOString() });
	// `refuse`: what the server answers instead (410 expired, the invite void, or a failed write).
	type Refusal = 'expired' | 'void' | 'failed';
	const STATES: Record<string, { left: number; locks: number; offline?: boolean; refuse?: Refusal }> = {
		invite: { left: 102, locks: 1 },
		'nothing-locked': { left: 102, locks: 0 },
		// C-25 §80-81: the last 30 s.
		'thirty-left': { left: 30, locks: 1 },
		expired: { left: 0, locks: 1 },
		offline: { left: 102, locks: 1, offline: true },
		'too-late': { left: 102, locks: 1, refuse: 'expired' },
		// "Alex's host invite expired." and the sheet closes.
		void: { left: 102, locks: 1, refuse: 'void' },
		// The toast, and the sheet stays.
		failed: { left: 102, locks: 1, refuse: 'failed' }
	};
	const answer =
		(refuse?: Refusal) =>
		async (_id: string, a: 'accept' | 'decline'): Promise<InviteOutcome> => {
			await new Promise((r) => setTimeout(r, 600));
			if (refuse) return { kind: refuse };
			return a === 'accept'
				? { kind: 'accepted', host: { by: { singerId: 's-sam' }, since: '', locks: ['skip'], all: false } }
				: { kind: 'declined' };
		};

	let open = $state<string | null>(null);
	onMount(() => {
		const want = page.url.searchParams.get('c25');
		if (want && STATES[want]) open = want;
	});
</script>

<div class="open" data-c25>
	{#each Object.keys(STATES) as id (id)}
		<Button variant="secondary" size="tap" onclick={() => (open = id)} data-open={id}>{id}</Button>
	{/each}
</div>

{#each Object.entries(STATES) as [id, s] (id)}
	{#if open === id}
		<BecomeHostSheet
			open={true}
			invite={invite(s.left)}
			from={ALEX}
			locks={s.locks}
			offline={!!s.offline}
			onclose={() => (open = null)}
			ondone={() => (open = null)}
			onhostcontrols={() => {}}
			answer={answer(s.refuse)}
			now={() => NOW}
		/>
	{/if}
{/each}
<!-- The (client) shell's toaster, so the answers' toasts show here as they will on a page. -->
<EncToaster words={TOAST_WORDS} />

<style>
	.open {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-xs);
	}
</style>
