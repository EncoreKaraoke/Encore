<!-- G-27 and H-05 in the drawer's song card: NowCard wired to the party store. Reactions for everyone but the singers,
  one react op per tap; the singer's ripple; none of it when the room turned reactions off. The playback row (H-05):
  Pause/Resume, Restart and Skip as room capabilities with their toasts and Undo, End song on your own song behind
  its confirm, the "Only the singer" rule, a locked control's sheet, and the compact card at The line.
  shortcut: the locked sheet is the title and the sentence; C-24's Ask and plate are #2051's. A `locked` reject
  shows the toast only; C-24 opening from it lands with #2051. -->
<script lang="ts">
	import { tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { myStatusOf, roomReactionOf } from '$lib/party/derive';
	import type { LockView } from '$lib/party/types';
	import type { RoomControl, RoomOp } from '$lib/contract';
	import { ops } from '$lib/client/shell/session';
	import { leaveDrawer } from '$lib/client/shell/history.svelte';
	import { device } from '$lib/client/device.svelte';
	import { layout } from '$lib/client/layout.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';
	import { elapsedOf, nowViewOf, toFixOf } from '$lib/client/nowbar/from-party';
	import type { Reaction } from '$lib/client/cheer/ReactionsAccordion.svelte';
	import { capOf, cardCompact, opensInMin, skipActionOf } from './controls';
	import NowCard from './NowCard.svelte';

	// One clock tick a second while visible, for the progress and the room's reaction window.
	let nowMs = $state(Date.now());
	$effect(() => {
		const id = setInterval(() => {
			if (document.visibilityState === 'visible') nowMs = Date.now();
		}, 1000);
		return () => clearInterval(id);
	});

	const now = $derived(
		nowViewOf(party.now, { person: (id) => party.personView(id), song: (id) => party.songView(id) })
	);
	const mine = $derived(myStatusOf(party, nowMs).kind === 'singing');
	const meId = $derived(party.me?.singerId);
	const myName = $derived((meId && party.people.get(meId)?.firstName) || t.state.someone);
	const isHost = $derived(!!meId && party.room?.host?.by.singerId === meId);
	const names = $derived.by(() => {
		if (!now) return '';
		const lead = now.singer.id === meId ? t.singer.you : now.singer.firstName;
		if (!now.partner) return lead;
		return t.nowbar.duet(lead, now.partner.id === meId ? t.singer.you : now.partner.firstName);
	});
	const upNext = $derived.by(() => {
		const next = party.nextUp ? party.turns.get(party.nextUp.turnId) : null;
		if (!next) return null;
		const a = party.people.get(next.singer.singerId)?.firstName ?? '';
		const b = next.partner ? party.people.get(next.partner.singerId)?.firstName : undefined;
		return { names: t.cheer.names(a, b), many: !!b };
	});
	const cheers = $derived({
		count: party.cheers.people,
		names: party.cheers.cheering.length ? t.cheer.names(party.cheers.cheering[0]!, party.cheers.cheering[1]) : ''
	});
	const online = $derived(party.connection === 'online');
	const started = $derived(party.room?.started !== false);
	const reactions = $derived<'on' | 'off' | 'offline'>(
		party.room?.settings.tvOnScreen.cheers === false ? 'off' : online ? 'on' : 'offline'
	);
	// R3-05: no pulse while the drawer was opened at The line.
	const roomReaction = $derived(page.state.drawer === 'line' ? null : roomReactionOf(party.cheers.recent, nowMs));

	// 01 §4.5: +4 stays open or closed for the session.
	const RX_KEY = 'enc-drawer-rx';
	let rxOpen = $state(readOpen());
	function readOpen(): boolean {
		try {
			return sessionStorage.getItem(RX_KEY) === '1';
		} catch {
			return false;
		}
	}
	$effect(() => {
		try {
			sessionStorage.setItem(RX_KEY, rxOpen ? '1' : '0');
		} catch {
			// private mode: it opens closed next time
		}
	});

	// C-DRW-05: compact at The line on a short or large-text screen; ▾ opens it for this drawer only.
	let expanded = $state(false);
	let innerHeight = $state(typeof window === 'undefined' ? 800 : window.innerHeight);
	let wrap = $state<HTMLElement | null>(null);
	$effect(() => {
		if (!page.state.drawer) expanded = false;
	});
	const compact = $derived(
		cardCompact({ at: page.state.drawer ?? 'song', expanded, innerHeight, textSize: device.textSize })
	);
	// The line says "Reconnecting…" only while this card is compact and so says nothing itself (G-20).
	$effect(() => {
		layout.cardCompact = compact;
		return () => (layout.cardCompact = false);
	});
	async function expand() {
		expanded = true;
		await tick();
		// §6: focus the first playback button.
		wrap?.querySelector<HTMLElement>('.pbb:not(:disabled)')?.focus();
	}

	const cap = (control: RoomControl) =>
		capOf(control, {
			online,
			playing: !!party.now,
			started,
			mine,
			caps: party.me?.capabilities ?? {}
		});

	const host = $derived(party.room?.host ?? null);
	const hostName = $derived((host && party.people.get(host.by.singerId)?.firstName) || t.singer.host);
	// Without the host's row yet, the locked name reads "locked by the host" (DL-BLD-49).
	const lock = $derived.by<LockView | null>(() => {
		const by = host && party.personView(host.by.singerId);
		if (!by) return null;
		return host.away ? { by, away: { opensInMin: opensInMin(host.away, nowMs) ?? 1 } } : { by };
	});

	function react(kind: Reaction) {
		// D-06: one op per tap; the count is the server's, never bumped here.
		if (party.now) ops()?.run({ op: 'react', turnId: party.now.turnId, kind });
	}

	/** §6: a playback op whose toast lands on the ack, with the TV's line and its Undo while the song is unchanged. */
	function play(op: RoomOp, message: string, tv: string, inverse?: RoomOp) {
		const turnId = party.now?.turnId;
		ops()?.run(op, {
			message,
			tv,
			inverse,
			inverseWhile: () => !!turnId && party.now?.turnId === turnId
		});
	}
	function restart() {
		const n = party.now;
		if (!n) return;
		const at = Math.floor(elapsedOf(n, Date.now()));
		play({ op: 'play.restart' }, t.toast.restarted(now?.song.title ?? ''), t.notice.restart({ by: myName }), {
			op: 'play.seek',
			turnId: n.turnId,
			toSec: at
		});
	}
	function togglePause() {
		if (party.now?.state === 'paused')
			play({ op: 'play.resume' }, t.toast.playing, t.notice.play({ by: myName }), { op: 'play.pause' });
		else play({ op: 'play.pause' }, t.toast.paused, t.notice.pause({ by: myName }), { op: 'play.resume' });
	}

	// AR-08: both sheets load on the tap that opens them; event sheets, no history entry (AR-34).
	const endSheet = lazySheet('end-song', () => import('$lib/components/enc/sheet/Confirm.svelte'));
	const lockedSheet = lazySheet('locked', () => import('$lib/components/enc/sheet/ResponsiveSheet.svelte'));

	let endOpen = $state(false);
	function skip() {
		const n = party.now;
		if (!n) return;
		const action = skipActionOf({ mine, whoCanSkip: party.room?.settings.whoCanSkip, isHost });
		if (action === 'end') void endSheet.load().then((s) => s && (endOpen = true));
		else if (action === 'rule')
			toast.action(t.toast.skipRule, {
				label: t.toast.skipRuleAction,
				onaction: () => void leaveDrawer('/room/turns')
			});
		// The Undo token comes with the ack (D-38); when your own turn starts next there is none, and no Undo.
		else
			ops()?.run(
				{ op: 'play.skip', turnId: n.turnId },
				{
					message: t.toast.skipped(now?.singer.firstName ?? '', now?.song.title ?? ''),
					tv: t.notice.skip({ by: myName })
				}
			);
	}
	async function endMine() {
		if (party.now) ops()?.run({ op: 'play.end-mine', turnId: party.now.turnId });
	}

	// C-24 for a locked control: what is locked and by whom; a quiet host's locks lift in n minutes.
	let lockedLabel = $state<string | null>(null);
	const LABEL = { restart: t.room.playback.restart, pause: t.room.playback.pause, skip: t.room.playback.skip };
	const lockedBody = $derived(
		host?.away ? t.host.locked.quiet(hostName, opensInMin(host.away, nowMs) ?? 1) : t.host.locked.body(hostName)
	);
</script>

<svelte:window bind:innerHeight={innerHeight} />

<div class="wrap" bind:this={wrap}>
	<NowCard
		now={now}
		names={names}
		elapsedSec={elapsedOf(party.now, nowMs)}
		mine={mine}
		pre={party.room?.started === false}
		toFix={toFixOf(party.room)}
		upNext={upNext}
		compact={compact}
		cheers={cheers}
		bind:rxOpen={rxOpen}
		reactions={reactions}
		roomReaction={roomReaction}
		playback={{
			canRestart: cap('playback'),
			canPause: cap('playback'),
			canSkip: mine ? 'yes' : cap('skip'),
			lock,
			...(!online ? { disabledReason: t.line.offlineNote } : !started ? { disabledReason: t.drawer.preBody } : {}),
			onrestart: restart,
			ontogglepause: togglePause,
			onskip: skip,
			onlocked: (c) => void lockedSheet.load().then((s) => s && (lockedLabel = LABEL[c]))
		}}
		onreact={react}
		onfind={() => void goto(resolve('/search'))}
		onsetup={() => void leaveDrawer('/room')}
		onexpand={expand}
	/>
</div>

{#if endSheet.component}
	<endSheet.component
		bind:open={endOpen}
		title={t.confirm.endSong.title}
		body={t.confirm.endSong.body}
		confirmLabel={t.confirm.endSong.yes}
		offline={!online}
		onconfirm={endMine}
		oncancel={() => (endOpen = false)}
	/>
{/if}

{#if lockedSheet.component}
	<lockedSheet.component
		open={lockedLabel !== null}
		title={lockedLabel ? t.host.locked.title(lockedLabel) : ''}
		size="auto"
		onclose={() => (lockedLabel = null)}
		data-region="locked"
	>
		<p>{lockedBody}</p>
	</lockedSheet.component>
{/if}

<style>
	.wrap {
		display: contents;
	}
</style>
