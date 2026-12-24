<!-- ENC-NGTV-002 (next-gen tv.md §1, §4; T-02): Between, live. The one header over TvBetween: "Open mic" and
  "Who's next?" with an empty line, "Up next" and the next turn with Then and "+ N more" otherwise. A header state
  (Reconnecting, Couldn't play, Paused, Skipped, Last call) takes the left slot, and Reconnecting dims the stage. The
  lobby's rotations are gone (the 3-screen model). For ~3 s after a song, "Nice one" and its cheers (ENC-NGTV-005). -->
<script lang="ts">
	import type { TvSnapshot } from '$lib/party/tv-view';
	import type { HeaderState } from '../header/header';
	import { headerOf, stateOf } from '../header/header';
	import TvHeader from '../header/TvHeader.svelte';
	import TvBetween from '../between/TvBetween.svelte';
	import { turnViewOf } from './t04';
	import { hostIdOf, personOf } from '../person';
	import { afterSongLeft } from '../between/burst';
	import { tvClock } from '../rotation-clock';
	import { serverClock } from '../server-clock.svelte';
	import { thenTotal } from '../lobby/lobby';
	import { tvViews } from '../views';

	let { tv, states = [] }: { tv: TvSnapshot; states?: readonly HeaderState[] } = $props();
	const views = tvViews(() => tv);

	const nextUp = $derived(views.nextUp);
	// The turns after the hero, as TvBetween's Then row names them; TvBetween shows the first two.
	const rest = $derived.by(() => {
		const host = hostIdOf(tv);
		return tv.line.turns
			.filter((turn) => turn.id !== nextUp?.id)
			.map((turn) => turnViewOf(turn, tv.people, host))
			.filter((turn) => !!turn)
			.map((turn) => ({ who: turn.singer, ...(turn.partner && { partner: turn.partner }) }));
	});
	const more = $derived(Math.max(0, thenTotal(tv.line, nextUp?.id) - Math.min(2, rest.length)));
	const next = $derived(
		nextUp && {
			who: nextUp.singer,
			...(nextUp.partner && { partner: nextUp.partner }),
			song: { title: nextUp.song.title, artist: nextUp.song.artist },
			...((tv.nextUp?.status === 'picking' || tv.nextUp?.status === 'held') && { status: tv.nextUp.status })
		}
	);
	// ~3 s after a song sung to its end (tv.md §2, AT-TV-07): the header's Nice one names who sang what, and the song's
	// cheers take the visual box; a wake at its end, on the TV's one clock and core's time, settles the QR back.
	const last = $derived(tv.scenePayload.scene === 'lobby' ? tv.scenePayload.last : undefined);
	let clock = $state(0);
	const left = $derived.by(() => {
		void clock;
		return afterSongLeft(last, serverClock.now());
	});
	$effect(() => {
		if (left === null) return;
		return tvClock.hold(left, () => (clock = Date.now()));
	});
	const sang = $derived.by(() => {
		if (left === null || !last) return null;
		const host = hostIdOf(tv);
		const who = personOf(tv.people, last.singer.singerId, host);
		if (!who) return null;
		const partner = personOf(tv.people, last.partner?.singerId, host);
		return { who, ...(partner && { partner }), ...(last.song && { song: last.song }) };
	});
	const header = $derived(
		headerOf(
			sang ? { kind: 'nice-one', ...sang } : next ? { kind: 'up-next' } : { kind: 'open-mic' },
			stateOf(states, 'between')
		)
	);
	const cheers = $derived(sang && !header.state ? (last?.cheers ?? 0) : 0);
</script>

<div class="t02" data-screen-part="T-02">
	<TvHeader header={header} code={tv.room.code} here={tv.here.count} notices={views.notices} />
	<div class="body">
		<TvBetween
			next={next}
			then={rest}
			more={more}
			qrSvg={tv.room.qrSvg}
			code={tv.room.code}
			dim={header.dim}
			cheers={cheers}
		/>
	</div>
</div>

<style>
	/* The header, then Between in the rest of the safe frame (tv.md §4: the hero hangs from one fixed top). */
	.t02 {
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
		grid-template-columns: minmax(0, 1fr);
		row-gap: var(--enc-space-base);
		block-size: 100%;
		min-width: 0;
		color: var(--enc-color-text-primary);
	}
	.body {
		min-block-size: 0;
	}
</style>
