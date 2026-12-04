<!-- Ready for tonight (H-03 §3, H-04 §3–§6) on C-01's page: the heading, then C12's rows in the phone's order with
  their fixes, Ask the box's admin, Skip for tonight (with Undo) and Hide on my phone. Before the party starts the
  problems come first and the Ready rows fold into "{n} ready" (H-03). Stays open under every lock (R4B-07).
  shortcut: after the start the rows are all listed as they are; H-04's party-on next step, its "Checks keep running
  all night" caption and the split view's two-column grid are #2069's. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { device } from '$lib/client/device.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import CheckRow from '$lib/components/enc/checks/CheckRow.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import type { CheckView } from '$lib/party/types';
	import { canHideForRoom, listed } from './checks';
	import { askAdmin, hideForRoom, runFix } from './check-actions';

	let { views }: { views: CheckView[] } = $props();

	const started = $derived(party.room?.started ?? true);
	const offline = $derived(party.connection !== 'online');
	const nightId = $derived(party.room?.nightId ?? '');
	const wire = $derived(listed(party.room?.checks ?? []));
	const problems = $derived(views.filter((v) => v.state !== 'ready'));
	const ready = $derived(views.filter((v) => v.state === 'ready'));
	const me = $derived({ isHost: party.me?.isHost ?? false, isAdmin: party.me?.isAdmin ?? false });
	const canHide = (v: CheckView) => {
		const c = wire.find((x) => x.id === v.id);
		return !!c && canHideForRoom(c, me);
	};
	const fail = () => toast.fail(t.state.couldntSave);
	const adminWho = $derived(t.room.adminWho(party.room?.boxAdmin?.firstName));

	function handlers(v: CheckView) {
		return {
			onfix: async (action: string) => {
				if (!(await runFix(v.id, action))) return fail();
				if (action === 'sound.heard') toast.info(t.toast.check.ready(v.name), { durationMs: 2500 });
			},
			onhide: async (scope: 'me' | 'room') => {
				if (scope === 'me') {
					if (v.hiddenFor === 'me') return device.showCheck(nightId, v.id);
					device.hideCheck(nightId, v.id);
					return toast.undo(t.toast.check.hiddenMine, { kind: 'local', run: () => device.showCheck(nightId, v.id) });
				}
				if (!(await hideForRoom(v.id, true))) return fail();
				toast.undo(t.toast.check.skipped(v.name), {
					kind: 'local',
					run: () => void hideForRoom(v.id, false).then((ok) => ok || fail())
				});
			},
			onask: async () => {
				if (!(await askAdmin(v.id))) return fail();
				const first = party.room?.boxAdmin?.firstName;
				toast.info(t.toast.check.asked(adminWho, first ? `${first}'s` : 'their'));
			}
		};
	}
</script>

<section class="checks" data-region="checks" aria-labelledby="chkh">
	<div class="lbl">
		<h2 id="chkh">{t.room.checks.heading}</h2>
		{#if !started}<p class="sub">{t.room.checks.subBefore}</p>{/if}
	</div>
	{#snippet rows(list: CheckView[])}
		<ul class="chks" role="list">
			{#each list as v (v.id)}
				<CheckRow check={v} canHideForRoom={canHide(v)} offline={offline} {...handlers(v)} />
			{/each}
		</ul>
	{/snippet}
	{#if !started && problems.length && ready.length}
		{@render rows(problems)}
		<details class="okfold" data-region="ready-fold">
			<summary><Check aria-hidden="true" />{t.room.checks.readyFold(ready.length)}</summary>
			{@render rows(ready)}
		</details>
	{:else}
		{@render rows(views)}
	{/if}
</section>

<style>
	.checks {
		display: grid;
		gap: var(--enc-space-sm);
	}
	.lbl {
		display: grid;
		gap: var(--enc-space-3xs);
	}
	h2 {
		margin: 0;
		font-size: var(--enc-font-size-phone-title);
	}
	.sub {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.chks {
		display: grid;
		gap: var(--enc-space-xs);
		margin: 0;
		padding: 0;
	}
	.okfold > summary {
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		min-height: var(--enc-size-tap-min);
		font-size: var(--enc-font-size-phone-small);
		font-weight: 600;
		cursor: pointer;
	}
	.okfold > summary :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-status-ok-fg);
	}
</style>
