<!-- C-01 Room settings: the host card (who can change things), then, before the party starts, H-03's next step that
  ends in Start the party; then Ready for tonight's checks (H-03, H-04); then the area list that opens every Room
  settings page, inside the shared shell (C-04 §3.1). Ready for tonight stays open under any lock, so `control` is
  null. shortcut: H-04's party-on next step is #2069's. -->
<script lang="ts">
	import { tick } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { api } from '$lib/party/api';
	import { toast } from '$lib/components/enc/toast/toast';
	import { openSheet } from '$lib/client/shell/history.svelte';
	import { device } from '$lib/client/device.svelte';
	import RoomShell from '$lib/client/room/RoomShell.svelte';
	import HostCard from '$lib/client/room/HostCard.svelte';
	import HubAreas from '$lib/client/room/HubAreas.svelte';
	import NextStep from '$lib/client/room/NextStep.svelte';
	import ReadyChecks from '$lib/client/room/ReadyChecks.svelte';
	import { hostCardOf } from '$lib/client/room/hub';
	import { listed, nextStep, toView } from '$lib/client/room/checks';
	import { startParty } from '$lib/client/room/check-actions';

	// The quiet host's countdown re-renders each minute (C-01 §5 host away).
	let nowMs = $state(Date.now());
	$effect(() => {
		const id = setInterval(() => (nowMs = Date.now()), 60_000);
		return () => clearInterval(id);
	});
	const meId = $derived(party.me?.singerId);
	const nameOf = (id: string) => party.people.get(id)?.firstName ?? t.singer.host;
	const view = $derived(hostCardOf(party.room?.host ?? null, meId, nameOf, nowMs));

	// "Ask Alex" (C-24's ask, D-40): a second ask inside 2 min is a 429 cooldown, shown as the same toast.
	async function ask(): Promise<void> {
		if (view.kind !== 'other') return;
		const res = await api.post('/api/room/host/ask', { control: view.ask });
		if (!res.ok && res.code !== 'cooldown') return void toast.fail(t.state.couldntSave);
		const what = view.ask === 'host' ? t.host.take.beingHost : t.room.hostCard.what(view.ask);
		toast.info(t.toast.host.asked(view.name, (meId && party.people.get(meId)?.firstName) || t.state.someone, what));
	}

	// Ready for tonight (H-03, H-04): the six checks as this phone shows them.
	const offline = $derived(party.connection !== 'online');
	const nightId = $derived(party.room?.nightId ?? '');
	const checks = $derived(
		listed(party.room?.checks ?? []).map((c) =>
			toView(c, {
				hiddenMine: (id) => device.isHidden(nightId, id),
				tvDown: party.tv === 'reconnecting',
				offline,
				nameOf: (id) => party.people.get(id)?.firstName ?? t.state.someone,
				boxAdmin: party.room?.boxAdmin?.firstName
			})
		)
	);
	const started = $derived(party.room?.started ?? true);
	const step = $derived(nextStep(checks));

	/** H-03 §6: the first Not ready or Needs you row to the centre, focus on its first button. */
	function toFirstProblem(): void {
		const row = document.querySelector<HTMLElement>(
			'[data-region="checks"] [data-look="not-ready"], [data-region="checks"] [data-look="needs-you"]'
		);
		if (!row) return;
		const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches || device.reduceMotion;
		row.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
		row.querySelector<HTMLElement>('button:not(:disabled), a[href]')?.focus({ preventScroll: true });
	}
	// A fresh arrival before the party lands on the first problem, once the checks are in (the snapshot can come after
	// the page); Back and Forward keep the shell's title focus.
	let arrived = $state(false);
	afterNavigate(({ type }) => void (arrived = type !== 'popstate'));
	$effect(() => {
		if (!arrived || started || !checks.length) return;
		arrived = false;
		void tick().then(() => requestAnimationFrame(toFirstProblem));
	});

	// Start the party (D-39): not optimistic, one request however fast the taps; then Discover.
	let starting = $state(false);
	async function start(): Promise<void> {
		if (starting || offline) return;
		starting = true;
		const result = await startParty();
		starting = false;
		if (result === 'ended') return void (await goto(resolve('/ended')));
		if (result === 'failed') return void toast.fail(t.state.couldntSave);
		toast.info(t.toast.party.started);
		await goto(resolve('/discover'));
	}
</script>

<RoomShell title={t.room.hub.title} titleSplit={t.room.hub.titleSplit} back="/you" control={null} screen="C-01">
	<HostCard view={view} ontake={() => openSheet('', 'take-host')} onask={() => void ask()} />
	{#if !started}
		<NextStep step={step} offline={offline} starting={starting} onstart={() => void start()} onfix={toFirstProblem} />
	{/if}
	<ReadyChecks views={checks} />
	<HubAreas />
</RoomShell>
