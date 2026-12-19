<!-- G-24 §3.3 Singing with what hangs off it: End song's confirm, Restart and Key and guide (G-26), each over the
  sheet. Report lyrics opens ReportOver's sheet, which this host's parent mounts beside it, as it outlives the song.
  Rendered by `/turn` for your turn's own opening, and by the `(client)` pages as an overlay when the Now bar opens it
  (#5515), so the page under it is the real one. Its shallow sheets keep the overlay's `singing` mark, so closing one
  returns to the sheet, not the page. -->
<script module lang="ts">
	// vite.config.ts `define`: true in dev and fixture builds only.
	declare const __ENCORE_FIXTURES__: boolean | undefined;
</script>

<script lang="ts">
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import Confirm from '$lib/components/enc/sheet/Confirm.svelte';
	import Skip from '$lib/components/enc/icons/Skip.svelte';
	import { closeOverlay, openReportHere, openSoundHere } from '$lib/client/shell/history.svelte';
	import { lockViewOf } from '$lib/client/host/lock';
	import { KEY_TOAST_MS, keyLanding, setGuide, setKey, settledKey } from '$lib/client/turn/sound';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';
	import { ops } from '$lib/client/shell/session';
	import { togglePause } from '$lib/client/shell/pause';
	import { skipGap } from '$lib/client/shell/skip-gap';
	import { connectionBanner } from '$lib/client/state/useConnectionBanner.svelte';
	import { otherSinger } from '$lib/client/turn/turnState';
	import { markEndedMine, unmarkEndedMine } from '$lib/client/turn/handoff';
	import type { ErrorCode } from '$lib/party/phone-view';
	import Singing from './Singing.svelte';
	import { holdReportLine } from './ReportOver.svelte';

	let { rise = false, onclose }: { rise?: boolean; onclose: () => void } = $props();

	const now = $derived(party.now);
	const singer = $derived(now ? party.personView(now.singer.singerId) : null);
	const partner = $derived(now?.partner ? party.personView(now.partner.singerId) : null);
	const asPartner = $derived(!!partner && now?.partner?.singerId === party.me?.singerId);
	// Singing names the other singer as the mate, on either phone (#4971).
	const mate = $derived(otherSinger(singer, partner, party.me?.singerId));
	// The partner's Restart and Pause are the room's (DL-OWN-11, #5337): off under a `playback` lock, as the drawer's.
	const playLock = $derived.by(() => {
		if (!asPartner || party.me?.capabilities?.playback !== 'locked') return null;
		const by = lockViewOf(party.room?.host ?? null, (id) => party.personView(id), party.serverNow())?.by.firstName;
		return by ? t.errors.locked(by) : t.room.playback.lockedAriaNoHost(t.room.playback.restart);
	});
	const song = $derived(now ? party.songView(now.songId) : null);
	const offline = $derived(connectionBanner.showFor === 'offline');
	const pausedBy = $derived(now?.state === 'paused' && now.pausedBy ? party.personView(now.pausedBy.singerId) : null);
	// §5, §11 (#5135): a `stale` refusal means the stage already moved on; the screen underneath shows it, no toast.
	const quietStale = (code: ErrorCode) => (code === 'stale' ? null : undefined);

	let endOpen = $state(false);
	async function endMine(): Promise<void> {
		endOpen = false;
		if (!now) return;
		// The after-song says "ended early" (§5); the `playback` delta may come before the ack, so it's marked on send.
		const id = now.turnId;
		markEndedMine(id);
		ops()?.run(
			{ op: 'play.end-mine', turnId: id },
			{ refusalCopy: quietStale, onSettled: (ok) => void (ok || unmarkEndedMine(id)) }
		);
	}
	function restart(): void {
		// The toast is the ack's, as the drawer's: a refusal shows only the queue's own.
		ops()?.run({ op: 'play.restart' }, { message: t.toast.restarted(song?.title ?? ''), refusalCopy: quietStale });
	}
	// D-32 `?state=singing,confirm-endsong` (#2840): a fixture build's cold load opens End song's confirm over Singing.
	if (
		typeof __ENCORE_FIXTURES__ !== 'undefined' &&
		__ENCORE_FIXTURES__ &&
		(page.url.searchParams.get('state') ?? '').split(',').includes('confirm-endsong')
	)
		endOpen = true;

	// G-26: Key and guide, a shallow sheet over Singing (its module loads on open, AR-08).
	const soundSheet = lazySheet('sound', () => import('$lib/client/turn/SoundSheet.svelte'));
	const soundOpen = $derived(page.state.sheet === 'sound' && page.state.turn === now?.turnId);
	$effect(() => {
		if (soundOpen) void soundSheet.load();
	});
	// A `stale` key or guide refusal (stems or guide track not ready, #5764) rolls back with no toast, never "That song
	// has moved on" while the song is still on stage (#5774).
	const runOp: Parameters<typeof setGuide>[2] = (op, o) => ops()?.run(op, { refusalCopy: quietStale, ...o });

	// #5645: a TV that can't change the key plays a key set mid-song once the box has made it: the sheet says it's being
	// made, and the key's landing is told when the room starts hearing it.
	const made = $derived(party.keyChange === 'made' && !asPartner);
	const heard = $derived(now?.bakedKey ?? 0);
	const keyToast = (m: string, ms: number) => toast.info(m, { durationMs: ms });
	// A run of taps sends one key once it settles (`settledKey`); the stepper shows the key tapped until the server
	// answers, so a refused key rolls back with no toast.
	let pending = $state<{ turn: string; key: number } | null>(null);
	const keyTaps = settledKey(() => {
		const p = pending;
		if (!p || now?.turnId !== p.turn) return void (pending = null);
		setKey(now, p.key, runOp, keyToast, true, () => pending === p && (pending = null));
	});
	$effect(() => () => keyTaps.stop());
	const asked = $derived(pending && pending.turn === now?.turnId ? pending.key : (now?.keyShift ?? 0));
	const unmade = $derived(!pending && !!now?.keyUnmade);
	let was: { turn: string; key: number; heard: number } | null = null;
	$effect(() => {
		const is = now && made ? { turn: now.turnId, key: now.keyShift, heard, unmade: !!now.keyUnmade } : null;
		const said = is && was?.turn === is.turn ? keyLanding(was, is) : null;
		if (said) toast.info(said, { durationMs: KEY_TOAST_MS });
		was = is;
	});
</script>

{#if now && singer && song}
	<Singing
		turnId={now.turnId}
		now={now}
		singer={asPartner && partner ? partner : singer}
		partner={mate}
		song={song}
		pausedBy={pausedBy}
		cheers={party.cheers}
		onend={() => (endOpen = true)}
		onrestart={restart}
		offline={offline}
		onreport={(line) => {
			holdReportLine(line);
			openReportHere(now.songId);
		}}
		onsound={() => openSoundHere(now.turnId)}
		onclose={onclose}
		rise={rise}
		asPartner={asPartner}
		playLock={playLock}
		onpause={togglePause}
		onskipgap={(v) => skipGap(v)}
	/>
	{#if soundSheet.component}
		<soundSheet.component
			open={soundOpen}
			song={song}
			keyShift={party.keyChange === 'live' ? now.keyShift : made && !unmade ? asked : heard}
			guideLevel={now.guideLevel}
			canKey={party.keyChange !== 'off'}
			keyMaking={made && !unmade && asked !== heard ? asked : undefined}
			keyUnmade={made && unmade ? now.keyShift : undefined}
			showKey={!asPartner}
			hasGuide={!!party.songs.get(now.songId)?.hasGuide}
			offline={offline}
			onkey={(v: number) => {
				if (!made) return setKey(now, v, runOp, keyToast);
				pending = { turn: now.turnId, key: v };
				keyTaps.tap();
			}}
			onguide={(v: number) => setGuide(now, v, runOp)}
			onclose={closeOverlay}
		/>
	{/if}
	<Confirm
		bind:open={endOpen}
		title={t.confirm.endSong.title}
		body={t.confirm.endSong.body(!!party.nextUp)}
		confirmLabel={t.confirm.endSong.yes}
		icon={Skip}
		offline={offline}
		onconfirm={endMine}
		oncancel={() => (endOpen = false)}
	/>
{/if}
