<!-- C-22 Take host (C9 ResponsiveSheet): confirm becoming the room's host, saying up front that it locks nothing; with
  a host already, who it is and Ask {host}; as the host, Open Host controls. Not optimistic: the server decides who
  wins, and a 409 re-renders the sheet as that host's view with no toast. The screen opens it (shallow, AR-32) and
  routes: `ontook` and `onopencontrols` go to /room/host, the toast's Undo `onundone` to /room.
  shortcut: no screen mounts it until C-01 (/room) and C-23 (/room/host) land (#2050, #2066); the C-22 gallery section
  shows every view. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { durations } from '$lib/design/tokens';
	import type { HostState } from '$lib/contract/roles';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import { Button } from '$lib/components/ui/button';
	import { toast } from '$lib/components/enc/toast/toast';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Host from '$lib/components/enc/icons/Host.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import People from '$lib/components/enc/icons/People.svelte';
	import SumRows from './SumRows.svelte';
	import LockPlate from './LockPlate.svelte';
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
		ask?: () => Promise<'asked' | 'failed'>;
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
	let pending = $state(false);
	const view = $derived(takenBy && !host ? 'other' : takeHostView(host, meId));
	const hostName = $derived(nameOf(host?.by.singerId ?? takenBy ?? ''));
	const locks = $derived(host ? lockCount(host) : 0);

	const title = $derived(view === 'none' ? k.title : view === 'other' ? k.otherTitle(hostName) : k.youTitle);
	const rows = [
		{ icon: Check, ...k.still },
		{ icon: Lock, ...k.choose },
		{ icon: People, ...k.handOver }
	];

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
		toast.undo(t.toast.host.took, {
			kind: 'local',
			run: () => void undo().then((ok) => (ok ? onundone() : fail()))
		});
		afterClose(() => ontook(out.host));
	}

	async function onAsk() {
		if ((await ask()) === 'failed') return fail();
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

<ResponsiveSheet
	bind:open={open}
	title={title}
	subtitle={view === 'other' ? k.oneHost : undefined}
	size="auto"
	onclose={close}
	data-region="take-host"
	data-view={view}
>
	<div class="body" data-region="take-host-body">
		{#if view === 'none'}
			<p>{k.body}</p>
			<SumRows rows={rows} />
			<p class="small">{k.quietLift(graceMinutes)}</p>
		{:else if view === 'other'}
			<LockPlate lock={null} title={locks ? k.locked(hostName, locks) : k.nothingLocked} body={k.otherBody(hostName)} />
		{:else}
			<p>{k.youBody(sinceTime(host!.since))}</p>
		{/if}
	</div>
	{#snippet footer()}
		<div class="actions" data-region="take-host-actions">
			{#if view === 'none'}
				<Button
					variant="primary"
					size="action"
					block
					loading={pending}
					loadingLabel={k.yes}
					disabled={offline}
					disabledReason={offline ? t.state.offlineLine : undefined}
					onclick={onTake}
					data-take
				>
					<Host aria-hidden="true" />{k.yes}
				</Button>
			{:else if view === 'other'}
				<Button variant="primary" size="action" block onclick={onAsk} data-ask>
					<People aria-hidden="true" />{t.host.ask(hostName)}
				</Button>
			{:else}
				<Button variant="primary" size="action" block onclick={onOpenControls} data-open-controls>
					{k.openControls}
				</Button>
			{/if}
			<Button variant="quiet" size="action" block onclick={close} data-not-now>{t.state.notNow}</Button>
		</div>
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
	.actions {
		display: grid;
		gap: var(--enc-space-xs);
	}
</style>
