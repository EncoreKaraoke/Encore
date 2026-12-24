<!-- ENC-NGTV-002 (next-gen tv.md §1, §4; T-02): Between, live. The one header over TvBetween: "Open mic" and
  "Who's next?" with an empty line, "Up next" and the next turn with Then and "+ N more" otherwise. A header state
  (Reconnecting, Couldn't play, Paused, Skipped, Last call) takes the left slot, and Reconnecting dims the stage. The
  lobby's rotations are gone (the 3-screen model); the after-song cheers are ENC-NGTV-005's. -->
<script lang="ts">
	import type { TvSnapshot } from '$lib/party/tv-view';
	import type { HeaderState } from '../header/header';
	import { headerOf, stateOf } from '../header/header';
	import TvHeader from '../header/TvHeader.svelte';
	import TvBetween from '../between/TvBetween.svelte';
	import { turnViewOf } from './t04';
	import { hostIdOf } from '../person';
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
	const header = $derived(headerOf(next ? { kind: 'up-next' } : { kind: 'open-mic' }, stateOf(states, 'between')));
</script>

<div class="t02" data-screen-part="T-02">
	<TvHeader header={header} code={tv.room.code} here={tv.here.count} notices={views.notices} />
	<div class="body">
		<TvBetween next={next} then={rest} more={more} qrSvg={tv.room.qrSvg} code={tv.room.code} dim={header.dim} />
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
