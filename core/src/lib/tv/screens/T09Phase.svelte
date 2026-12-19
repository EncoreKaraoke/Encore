<!-- T-09 Phase change (screens/tv/T-09): the room changes mood together, between songs, for the server's 8 s. One
  centred column: the sign catching (warm-up OPEN, late LAST CALL), the phase word with its static halo, the sub-line,
  and Up next, whose place a live room notice takes (TVS-17). The corner QR and the host chip sit in the frame's
  corners. The backdrop's change is TvApp's (its veil); nothing here moves but the sign, once. -->
<script lang="ts">
	import type { TvSnapshot } from '$lib/party/tv-view';
	import { t } from '$lib/copy/en-tv-screens';
	import TvCorner from '../qr/TvCorner.svelte';
	import SignPlate from '../signs/SignPlate.svelte';
	import NeonWord from '../signs/NeonWord.svelte';
	import TvChip from '../chips/TvChip.svelte';
	import HostChip from '../notices/HostChip.svelte';
	import RoomNotice from '../notices/RoomNotice.svelte';
	import { tvViews } from '../views';
	import { phaseCard } from './phase';
	import { untrack } from 'svelte';
	import { onFrame } from '../frame';
	import { warmLobby } from '../lobby/lobby-warm';

	let { tv }: { tv: TvSnapshot } = $props();
	const views = tvViews(() => tv);
	// #3797: the card hands over to T-02 when it ends; a task after its first frame, the lobby is warmed (`warmLobby`).
	$effect(() => {
		let stop = () => {};
		const off = onFrame(() => (stop = untrack(() => warmLobby(tv))), { once: true });
		return () => (off(), stop());
	});

	const card = $derived(phaseCard(tv));
	// The turn's own song (T-02's contract); its title is empty when the song isn't in the room's list.
	const next = $derived(views.nextUp);
	const host = $derived(views.host);
	const notices = $derived(views.notices);
</script>

<div class="phase" data-phase-card={tv.room.phase}>
	<div class="col">
		{#if card.sign}<SignPlate word={card.sign} lit catching />{/if}
		<h1 class="word"><NeonWord text={card.word} size="sign" glow={card.glow} halo="plate" /></h1>
		<p class="sub">{card.sub}</p>
		<RoomNotice notices={notices}>
			{#if next}
				<p class="next" data-region="next-up">
					<span class="label">{t.tv.t09.upNext}</span>
					<TvChip person={next.singer} partner={next.partner ?? undefined} size="md" />
					{#if next.picking}<em class="title">{t.tv.line.picking}</em>
					{:else if next.song.title}<span class="title" data-song-meta>{next.song.title}</span>{/if}
				</p>
			{/if}
		</RoomNotice>
	</div>
	<TvCorner room={tv.room} />
	{#if host}
		<div class="host"><HostChip host={host} locks={tv.here.host?.locks ?? []} /></div>
	{/if}
</div>

<style>
	.phase {
		display: grid;
		place-items: center;
		block-size: 100%;
	}
	/* T-09 §3: one centred column, 16 apart. */
	.col {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--enc-space-base);
		max-inline-size: 100%;
		text-align: center;
	}
	.word {
		margin: 0;
		font: inherit;
		text-wrap: balance;
	}
	.sub {
		margin: 0;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-name);
	}
	.next {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.8rem;
		margin: 0;
	}
	/* §3: only the title takes a second line; the label and the chip hold. */
	.label {
		flex: none;
		white-space: nowrap;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-secondary);
	}
	/* §3: the title at body size, 2 lines then "…". */
	.title {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
		max-inline-size: 22rem;
		font-size: var(--enc-font-size-tv960-body);
		text-align: start;
	}
	/* The frame's corners (TVS-20): the QR top-right (TvCorner), the host chip bottom-right. */
	.host {
		position: absolute;
		inset-block-end: 0;
		inset-inline-end: 0;
	}
</style>
