<!-- G-27 (02 C10, D-06) in the drawer's song card: NowCard wired to the party store. Reactions for everyone but the
  singers (Clap, +4 for Love, On fire, Star, Again!), one react op per tap through the ops queue; the singer's ripple
  ("4 people cheered · Jo and Priya just now"); none of it when the room turned reactions off; disabled offline.
  shortcut: the playback row sends the playback ops, which the server answers once ENC-API-025 (#1916) lands, and its
  End song confirm, the locked sheet and the setup button are H-05's (#2006). -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { myStatusOf, roomReactionOf } from '$lib/party/derive';
	import type { Capability } from '$lib/party/types';
	import type { RoomControl } from '$lib/contract';
	import { ops } from '$lib/client/shell/session';
	import { toast } from '$lib/components/enc/toast/toast';
	import { elapsedOf, nowViewOf, toFixOf } from '$lib/client/nowbar/from-party';
	import type { Reaction } from '$lib/client/cheer/ReactionsAccordion.svelte';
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
	const names = $derived.by(() => {
		if (!now) return '';
		const me = party.me?.singerId;
		const lead = now.singer.id === me ? t.singer.you : now.singer.firstName;
		if (!now.partner) return lead;
		return t.nowbar.duet(lead, now.partner.id === me ? t.singer.you : now.partner.firstName);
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

	const cap = (control: RoomControl): Capability => (!online ? 'offline' : (party.me?.capabilities[control] ?? 'none'));

	function react(kind: Reaction) {
		// D-06: one op per tap; the count is the server's, never bumped here.
		if (party.now) ops()?.run({ op: 'react', turnId: party.now.turnId, kind });
	}
	const send = (op: Parameters<NonNullable<ReturnType<typeof ops>>['run']>[0]) => void ops()?.run(op);
	const hostName = $derived(
		(party.room?.host && party.people.get(party.room.host.by.singerId)?.firstName) || t.singer.host
	);
</script>

<NowCard
	now={now}
	names={names}
	elapsedSec={elapsedOf(party.now, nowMs)}
	mine={mine}
	pre={party.room?.started === false}
	toFix={toFixOf(party.room)}
	upNext={upNext}
	cheers={cheers}
	bind:rxOpen={rxOpen}
	reactions={reactions}
	roomReaction={roomReaction}
	playback={{
		canRestart: cap('playback'),
		canPause: cap('playback'),
		canSkip: cap('skip'),
		...(online ? {} : { disabledReason: t.state.offlineLine }),
		onrestart: () => send({ op: 'play.restart' }),
		ontogglepause: () => send({ op: party.now?.state === 'paused' ? 'play.resume' : 'play.pause' }),
		onskip: () => {
			// shortcut: ending your own song asks first (H-05); until then the card's Skip is only for others' songs.
			if (!mine && party.now) send({ op: 'play.skip', turnId: party.now.turnId });
		},
		onlocked: () => toast.fail(t.host.locked.body(hostName))
	}}
	onreact={react}
	onfind={() => void goto(resolve('/search'))}
/>
