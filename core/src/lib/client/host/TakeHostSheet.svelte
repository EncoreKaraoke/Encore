<!-- C-22 Take host (C9 ResponsiveSheet): confirm becoming the room's host, saying up front that it locks nothing; with
  a host already, who it is and Ask {host}; as the host, Open Host controls. Not optimistic: the server decides who
  wins, and a 409 re-renders the sheet as that host's view with no toast. The screen opens it (shallow, AR-32) and
  routes: `ontook` and `onopencontrols` go to /room/host, the toast's Undo `onundone` to /room. PartyTakeHost mounts
  it; the C-22 gallery section shows every view. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { t } from '$lib/copy';
	import { durations } from '$lib/design/tokens';
	import type { HostState } from '$lib/party/phone-view';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import SheetActions from '$lib/components/enc/sheet/SheetActions.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import Host from '$lib/components/enc/icons/Host.svelte';
	import People from '$lib/components/enc/icons/People.svelte';
	import LockPlate from './LockPlate.svelte';
	import { here } from '$lib/client/wide/here';
	import { askHost, lockCount, sinceTime, takeHost, takeHostView, undoTakeHost, type TakeOutcome } from './take-host';

	interface Props {
		open: boolean;
		host: HostState | null;
		meId: string | null;
		/** First names by singer id: the host's, and the asker's own for the Ask toast. */
		nameOf: (singerId: string) => string;
		/** The room's "Skip a quiet phone after" (D-43), for the quiet-lift line. */
		graceMinutes: number;
		offline: boolean;
		onclose: () => void;
		ontook: (host: HostState) => void;
		onopencontrols: () => void;
		onundone: () => void;
		/** The writes, swappable so the gallery shows the flow without a box. */
		take?: () => Promise<TakeOutcome>;
		ask?: () => Promise<'asked' | 'failed' | 'busy'>;
		undo?: () => Promise<boolean>;
	}
	let {
		open = $bindable(),
		host,
		meId,
		nameOf,
		graceMinutes,
		offline,
		onclose,
		ontook,
		onopencontrols,
		onundone,
		take = takeHost,
		ask = askHost,
		undo = undoTakeHost
	}: Props = $props();

	const k = t.host.take;
	// A 409 names the winner before their room.patch arrives; the live host wins once it does.
	let takenBy = $state<string | null>(null);
	// Only until a room.patch names the host: any change of host, to the winner or to none, ends it (#4940), so a
	// winner who has stopped hosting is never named here.
	let hostSeen = untrack(() => host?.by.singerId ?? null);
	$effect(() => {
		const id = host?.by.singerId ?? null;
		if (id === hostSeen) return;
		hostSeen = id;
		takenBy = null;
	});
	let pending = $state(false);
	const view = $derived(takenBy && !host ? 'other' : takeHostView(host, meId));
	const hostName = $derived(nameOf(host?.by.singerId ?? takenBy ?? ''));
	const locks = $derived(host ? lockCount(host) : 0);

	const title = $derived(view === 'none' ? k.title : view === 'other' ? k.otherTitle(hostName) : k.youTitle);

	// After the sheet's close, then the next page (C-22 §9); at once under reduced motion.
	const afterClose = (fn: () => void) => {
		const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
		setTimeout(fn, reduce ? 0 : durations.ui);
	};
	const fail = () => toast.fail(t.state.couldntSave);

	async function onTake() {
		if (pending || offline) return;
		pending = true;
		const out = await take();
		pending = false;
		if (out.kind === 'taken') {
			takenBy = out.hostId;
			return;
		}
		if (out.kind === 'failed') return fail();
		open = false;
		toast.undo(t.host.take.youTitle, {
			kind: 'local',
			run: () => void undo().then((ok) => (ok ? onundone() : fail()))
		});
		afterClose(() => ontook(out.host));
	}

	async function onAsk() {
		const asked = await ask();
		if (asked === 'busy') return;
		if (asked === 'failed') return fail();
		toast.info(t.toast.host.asked(hostName, nameOf(meId ?? ''), k.beingHost));
		close();
	}

	function onOpenControls() {
		open = false;
		afterClose(onopencontrols);
	}

	function close() {
		open = false;
		takenBy = null;
		onclose();
	}
</script>

<ResponsiveSheet bind:open={open} title={title} size="auto" onclose={close} data-region="take-host" data-view={view}>
	<div class="body" data-region="take-host-body">
		{#if view === 'none'}
			<p class="small">{here(k.quietLift(graceMinutes))}</p>
		{:else if view === 'other'}
			<LockPlate lock={null} title={locks ? k.locked(hostName, locks) : k.nothingLocked} body="" />
		{:else}
			<p>{k.youBody(sinceTime(host!.since))}</p>
		{/if}
	</div>
	{#snippet footer()}
		{@const notNow = { label: t.state.notNow, onclick: close, 'data-not-now': '' }}
		{#if view === 'none'}
			<SheetActions
				primary={{
					label: k.yes,
					icon: Host,
					loading: pending,
					loadingLabel: k.yes,
					disabled: offline,
					disabledReason: offline ? t.state.conn.chip : undefined,
					onclick: onTake,
					'data-take': ''
				}}
				secondary={notNow}
			/>
		{:else if view === 'other'}
			<SheetActions
				primary={{ label: t.host.ask(hostName), icon: People, onclick: onAsk, 'data-ask': '' }}
				secondary={notNow}
			/>
		{:else}
			<SheetActions
				primary={{ label: k.openControls, onclick: onOpenControls, 'data-open-controls': '' }}
				secondary={notNow}
			/>
		{/if}
	{/snippet}
</ResponsiveSheet>

<style>
	.body {
		display: grid;
		gap: var(--enc-space-base);
	}
	p {
		margin: 0;
		color: var(--enc-color-text-secondary);
		text-wrap: pretty;
	}
	.small {
		font-size: var(--enc-font-size-phone-small);
	}
</style>
