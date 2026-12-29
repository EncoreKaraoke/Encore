<!-- This box (C-01's admin page, /room/box, ENC-NGSET-010): the Server admin's box settings on the phone, at the foot of Room settings.
  Processing at once and Remake songs at higher quality save in their rows (`PUT /api/admin/rules`); every other row is
  a door into its admin page. Hosts and guests get not found (+page.server.ts). See docs/FRONTEND.md#this-box-c-01. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import RoomShell from '$lib/client/room/RoomShell.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import SettingsConfirmRow from '$lib/components/enc/settings/SettingsConfirmRow.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { party } from '$lib/party/store.svelte';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { NO_LIMIT_STEP, boxFromStep, boxSteps } from '$lib/settings-limits';
	import {
		boxDoorsOf,
		loadFacts,
		loadRules,
		putRules,
		signOutEverywhere,
		type BoxDoor,
		type BoxFacts,
		type BoxRules
	} from '$lib/client/room/this-box';

	const k = t.room.box;

	let rules = $state<BoxRules | null>(null);
	let facts = $state<BoxFacts | null>(null);
	onMount(() => {
		void loadRules().then((r) => r.ok && (rules = r.data));
		void loadFacts().then((r) => r.ok && (facts = r.data));
	});
	const doors = $derived(boxDoorsOf(rules, facts));
	// #6335: each row waits offline itself (S-01 §6), so the shell leaves the page enabled.
	const offline = $derived(party.connection !== 'online');

	async function put(patch: Parameters<typeof putRules>[0]): Promise<void> {
		rules = await putRules(patch);
	}

	async function signOut(): Promise<void> {
		if (!(await signOutEverywhere())) return void toast.fail(t.state.couldntSave);
		toast.info(k.signedOut);
		await goto(resolve('/room'));
	}
</script>

{#snippet door(d: BoxDoor)}
	<SettingsRow label={d.label} control={{ kind: 'navigate', href: d.href, value: d.value }} />
{/snippet}

<RoomShell title={k.title} back="/room" control={null} screen="C-01" ownOffline>
	{#if rules}
		{@const rl = rules}
		{@const steps = boxSteps(rl.perSinger, rl.floor)}
		{@const held = steps.value > steps.min ? undefined : rl.floor === null ? k.heldOpen : k.atLeast(steps.min)}
		<div class="page" data-region="this-box">
			<SettingsGroup flat>
				<SettingsRow label={k.signedIn} control={{ kind: 'info', value: k.onPhone }} />
			</SettingsGroup>
			<SettingsGroup flat>
				{#each doors[0] as d (d.label)}{@render door(d)}{/each}
				<!-- NG-073: 1 to 20, then No limit; NG-071 (5): never below the room's Songs in queue (AT-SET-03). -->
				<SettingsRow
					label={k.processing}
					helper={held ?? t.room.turns.limit.hint}
					offline={offline}
					control={{
						kind: 'stepper',
						...steps,
						format: (n) => (n === NO_LIMIT_STEP ? t.room.turns.limit.none : String(n)),
						decLabel: k.fewer,
						incLabel: k.more,
						...(held ? { minReason: held } : {}),
						onchange: (v) => put({ perSinger: boxFromStep(v) })
					}}
				/>
				<SettingsRow
					label={k.remake}
					offline={offline}
					control={{ kind: 'toggle', checked: rl.upgrade, onchange: (v) => put({ upgrade: v }) }}
				/>
				{#each doors[1] as d (d.label)}{@render door(d)}{/each}
			</SettingsGroup>
			<SettingsGroup flat>
				{#each doors[2] as d (d.label)}{@render door(d)}{/each}
			</SettingsGroup>
			<SettingsGroup flat>
				<SettingsRow label={k.server} control={{ kind: 'info', value: k.setOnBox }} />
				<SettingsConfirmRow
					label={k.signOut}
					question={k.signOutAsk}
					keep={t.state.cancel}
					act={k.signOutAct}
					offline={offline}
					onconfirm={signOut}
				/>
			</SettingsGroup>
		</div>
	{:else}
		<div class="skel" aria-hidden="true">
			{#each { length: 3 }, i (i)}<Skeleton variant="cover" />{/each}
		</div>
	{/if}
</RoomShell>

<style>
	.page,
	.skel {
		display: grid;
		gap: var(--enc-space-lg);
	}
</style>
