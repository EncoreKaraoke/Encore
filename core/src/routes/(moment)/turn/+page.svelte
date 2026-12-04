<!-- /turn (G-24 §1.2): one route for the turn screens; which shows is state, never the URL (01 §6.3), from
  `resolveTurnScreen`. You're up (and its partner-not-ready form) and Singing are G-24's own; Start, or the room's
  count reaching 0, sends `play.resume` once, and the screen changes on the server's `playback` delta. End song asks
  first (no history entry, AR-34); Report a lyrics problem is a shallow sheet over `/turn`.
  shortcut: the after-song (G-24 slice 3), Waiting, On deck and Song didn't play (G-22, G-23, G-25) are still the
  stand-in below (DL-BLD-58) until their tasks land. -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { Button } from '$lib/components/ui/button';
	import { toast } from '$lib/components/enc/toast/toast';
	import Confirm from '$lib/components/enc/sheet/Confirm.svelte';
	import { closeOverlay, finishMoment, openReportHere } from '$lib/client/shell/history.svelte';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';
	import { ops } from '$lib/client/shell/session';
	import YoureUp from '$lib/client/turn/YoureUp.svelte';
	import Singing from '$lib/client/turn/Singing.svelte';
	import { countdownFor } from '$lib/client/turn/countdown';
	import { resolveTurnScreen } from '$lib/client/turn/turnState';

	const screen = $derived(
		resolveTurnScreen({
			me: party.me?.singerId,
			now: party.now,
			turns: party.turns,
			lineOrder: party.lineOrder,
			people: party.people,
			nextUp: party.nextUp,
			myTurns: party.myTurns,
			afterSong: false
		})
	);
	const up = $derived(screen === 'up' || screen === 'partner');
	const now = $derived(party.now);
	const singer = $derived(now ? party.personView(now.singer.singerId) : null);
	const partner = $derived(now?.partner ? party.personView(now.partner.singerId) : null);
	const song = $derived(now ? party.songView(now.songId) : null);
	const offline = $derived(party.connection === 'offline' || party.connection === 'reconnecting');

	// §7.2: the room's count (D-43, 5 s unless set), kept per turn; it holds offline, hidden, or while asking.
	const autoStartSec = $derived(party.room?.settings?.autoStartSec ?? 5);
	const count = $derived(up && now ? countdownFor(now.turnId, autoStartSec) : null);
	let left = $state<number | null>(null);
	let starting = $state(false);
	$effect(() => {
		const c = count;
		left = c?.left ?? null;
		starting = false;
		if (!c) return;
		const id = setInterval(() => {
			const due = c.step({ offline, other: screen === 'partner' || document.hidden });
			left = c.left;
			if (due) start();
		}, 1_000);
		return () => clearInterval(id);
	});

	/** §6: Start, by tap or at 0. Not optimistic: Singing comes with the `playback` delta, and a refusal (its toast is
	 *  the queue's) gives the button back, so it can be tapped again. */
	function start(): void {
		if (starting || offline) return;
		starting = true;
		const sent = ops()?.run({ op: 'play.resume' }, { onSettled: (ok) => void (ok || (starting = false)) });
		if (!sent) starting = false;
	}
	function solo(): void {
		if (now) ops()?.run({ op: 'duet.leave', turnId: now.turnId });
	}
	/** §6: Move us later is not optimistic either: the toast and home come with the ack. A refusal (`stale`: nobody
	 *  waits behind) keeps the plate, with the queue's own toast. */
	let moving = false;
	function later(): void {
		if (!now || moving) return;
		moving = true;
		const sent = ops()?.run(
			{ op: 'line.let-others-first', turnId: now.turnId },
			{
				onSettled: (ok) => {
					moving = false;
					if (!ok) return;
					toast.info(t.toast.duetLater);
					void goto(resolve('/'), { replaceState: true });
				}
			}
		);
		if (!sent) moving = false;
	}

	// §3.3 Singing: who paused it, End song's confirm, Restart, and the report sheet over /turn.
	const pausedBy = $derived(now?.state === 'paused' && now.pausedBy ? party.personView(now.pausedBy.singerId) : null);
	let endOpen = $state(false);
	async function endMine(): Promise<void> {
		endOpen = false;
		if (now) ops()?.run({ op: 'play.end-mine', turnId: now.turnId });
	}
	function restart(): void {
		// The toast is the ack's, as the drawer's: a refusal shows only the queue's own.
		ops()?.run({ op: 'play.restart' }, { message: t.toast.restarted(song?.title ?? '') });
	}
	const reportSheet = lazySheet('report', () => import('$lib/client/song/ReportSheet.svelte'));
	const reportId = $derived(page.state.sheet === 'report' ? page.state.song : undefined);
	$effect(() => {
		if (reportId) void reportSheet.load();
	});
</script>

{#if up && now && singer && song}
	{#key now.turnId}
		<YoureUp
			turnId={now.turnId}
			singer={singer}
			partner={partner}
			song={song}
			keyShift={now.keyShift}
			guideLevel={now.guideLevel}
			partnerMissing={screen === 'partner'}
			left={screen === 'partner' ? null : left}
			offline={offline}
			starting={starting}
			onstart={start}
			onsolo={solo}
			onlater={later}
		/>
	{/key}
{:else if screen === 'singing' && now && singer && song}
	<Singing
		turnId={now.turnId}
		now={now}
		singer={singer}
		partner={partner}
		song={song}
		pausedBy={pausedBy}
		cheers={party.cheers}
		onend={() => (endOpen = true)}
		onrestart={restart}
		onreport={() => openReportHere(now.songId)}
	/>
	<Confirm
		bind:open={endOpen}
		title={t.confirm.endSong.title}
		body={t.confirm.endSong.body}
		confirmLabel={t.confirm.endSong.yes}
		offline={offline}
		onconfirm={endMine}
		oncancel={() => (endOpen = false)}
	/>
	{#if reportSheet.component && reportId}
		{#key reportId}<reportSheet.component id={reportId} onclose={closeOverlay} />{/key}
	{/if}
{:else}
	<main data-stand-in="turn">
		<h1>{t.nowbar.youreNext}</h1>
		<!-- Back to a (client) page, G-29 You, which the shell is tested from. -->
		<a href={resolve('/you')}>{t.nav.you}</a>
		<Button variant="secondary" size="tap" onclick={() => finishMoment(resolve('/you'))}
			>{t.room.playback.endSong}</Button
		>
	</main>
{/if}
