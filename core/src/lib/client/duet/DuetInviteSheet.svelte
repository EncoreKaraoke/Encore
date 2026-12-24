<!-- G-28 Sing together, the invite's answer at `/duet/[mediaId]?invite=…`: who asked, the song, and when their turn
  is; Sing with sends `duet.accept`, Not this time `duet.decline`. An invite that is gone (run out, answered, the
  turn removed, answered on your other phone) is the No invites state. Offline both dim, and a tap says why (lean P3).
  The time left is the kit's CountdownChip; at 0:00 no answer counts as Not this time, so the sheet closes with its
  toast (core plays the turn solo and tells the inviter the same, duet-expiry.ts). The answers are answer.ts's. -->
<script lang="ts">
	import { t, ord } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import SheetActions from '$lib/components/enc/sheet/SheetActions.svelte';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import Duet from '$lib/components/enc/icons/Duet.svelte';
	import CountdownChip from '$lib/components/enc/disclosure/CountdownChip.svelte';
	import { askerOf, inviteFor, ranOutOf, turnOrStage } from './duet';
	import { acceptInvite, declineInvite, spotOf } from './answer';

	let { id, invite, onclose }: { id: string; invite: string; onclose: () => void } = $props();

	// The invite runs on core's clock: a phone set ahead must not end it early (the #3740 review).
	// The turn on stage's invite too, in its intro (#5332 nit 16).
	const turn = $derived(inviteFor(party.turns, invite, party.me?.singerId, party.serverNow(), party.now));
	const endsAt = $derived(turn?.duet?.expiresAt ? Date.parse(turn.duet.expiresAt) : NaN);
	/** The chip counts on this phone's clock, so its end is core's moved onto it. */
	const chipAt = $derived(endsAt - party.clockOffsetMs);
	/** `duet.accept` refused (it ran out on the way): the No invites state, saying so. */
	let expired = $state(false);
	const live = $derived(turn && !expired ? turn : null);

	$effect(() => party.hold([id]));
	const song = $derived(party.songView(live?.songId ?? id));
	// An ask (#4515) is on your own turn, so it came from the one who asked, and its "when" line (your own place) is left out.
	const inviter = $derived(live ? party.personView(askerOf(live)) : null);
	const name = $derived(inviter?.firstName ?? '');

	const online = $derived(party.connection === 'online');
	let answering = $state(false);
	const off = $derived({ disabled: answering, disabledReason: undefined, offline: !online });

	function yes(): void {
		if (!live || answering) return;
		answering = true;
		// `stale` is the run-out line alone; another refusal toasts and the sheet stays.
		acceptInvite(live.id, song?.title ?? '', name, {
			expired: () => (expired = true),
			settled: (ok) => {
				answering = false;
				// Joined: the invite going now is the join, never a run-out.
				if (ok) ended = true;
				if (ok) onclose();
			}
		});
	}

	function no(): void {
		if (!live) return;
		declineInvite(live.id, name);
		onclose();
	}

	/** 0:00 with no answer: core's own expiry ends the invite (duet-expiry.ts), so the sheet just closes. You never
	 *  answered, so there is no "Told {name}" toast (#5332). An answer already on its way keeps the sheet. */
	let ended = false;
	function ranOut(): void {
		if (ended || answering || expired) return;
		ended = true;
		onclose();
	}

	// Core expires the invite at its end (duet-expiry.ts), and that delta usually lands before the chip's next tick
	// takes the sheet down: an invite whose turn goes solo at its end ran out the same way (`ranOutOf`), as does one
	// still invited past its end, dropped before that tick. One joined or removed, or gone earlier, is not, and shows
	// No invites.
	let last: { turnId: string; endsAt: number } | null = null;
	$effect(() => {
		if (live) {
			last = { turnId: live.id, endsAt };
			return;
		}
		const was = last;
		last = null;
		if (was && ranOutOf(turnOrStage(party.turns, was.turnId, party.now), was.endsAt, party.serverNow())) ranOut();
	});
</script>

<ResponsiveSheet
	open={true}
	title={live ? t.duet.invite.title(name) : t.duet.invite.noneTitle}
	size="auto"
	aria-label={live ? t.duet.invite.label(name) : undefined}
	data-region="duet-invite"
	onclose={onclose}
	footer={live ? footer : undefined}
>
	<Loading pending={party.room === null} label={t.state.loading.generic} shape="rows" count={3} sub={false}>
		{#if live && inviter}
			{@const when = live.etaMin == null || live.duet?.asked ? null : t.duet.invite.when(name, live.etaMin)}
			<div class="inv">
				<!-- Lean §3.6a.4: the time left is the kit's countdown chip beside the inviter's chip, as C-25's. -->
				<div class="chiprow">
					<SingerChip person={inviter} size="lg" showHost />{#if Number.isFinite(chipAt)}<CountdownChip
							expiresAt={chipAt}
							label={t.state.expiresIn}
							onexpire={ranOut}
						/>{/if}
				</div>
				{#if song}
					<p class="song" data-region="invite-song">
						<span class="art"
							><SongArt song={song}
								>{#if song.duet}<Duet aria-hidden="true" />{/if}</SongArt
							></span
						>
						<span data-song-meta><b>{song.title}</b><small>{song.artist}</small></span>
					</p>
				{/if}
				<!-- #5332: stepped out, the inviter has no place or wait, so there is no "when" line. -->
				{#if when}<p class="when">{when[0]}<b>{ord(spotOf(live.id))}</b>{when[1]}</p>{/if}
			</div>
		{:else if expired}
			<!-- DL-BLD-82: no invites is the title alone. -->
			<p class="small" role="status">{t.duet.expired}</p>
		{/if}
	</Loading>
</ResponsiveSheet>

{#snippet footer()}
	<!-- Both off with no reason only while Sing with is on its way (its spinner); offline's why is P3's tap. -->
	<SheetActions
		primary={{ label: t.duet.invite.yes(name), icon: Duet, loading: answering, ...off, onclick: yes }}
		secondary={{ label: t.duet.invite.no, ...off, onclick: no }}
	/>
{/snippet}

<style>
	/* The prototype's `.chiprow`. */
	.chiprow {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs);
	}
	/* The prototype's sheet body spacing between the chip, the song, the when box and the caption. */
	.inv {
		display: grid;
		gap: var(--enc-space-base);
	}
	.song {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		margin: 0;
		padding: var(--enc-space-md);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
		min-width: 0;
	}
	.song > span:last-child {
		display: grid;
		flex: 1;
		min-width: 0;
		grid-template-columns: minmax(0, 1fr);
	}
	/* RoT §3.9.8: title and artist wrap at spaces; a word wider than the line is cut with "…", never split. */
	.song > span:last-child > * {
		overflow-x: clip;
		text-overflow: ellipsis;
	}
	.song b {
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-phone-title);
		font-stretch: condensed;
		line-height: var(--enc-font-line-height-snug);
		/* The prototype's title is the sheet's own text colour, not the sheet body's muted one. */
		color: var(--enc-color-text-primary);
	}
	.art {
		display: block;
		flex: none;
		width: var(--enc-size-art-row);
	}
	small,
	.small {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	/* The "when" box (§3): sunken, a hairline, the ordinal in the sign face. Wide it loses its fill (phase 5). */
	.when {
		margin: 0;
		padding: var(--enc-space-sm) var(--enc-space-md);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-sunken);
		color: var(--enc-color-text-secondary);
	}
	.when b {
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-label);
		color: var(--enc-color-text-primary);
	}
	@media (width >= 64em) {
		.when {
			padding: 0;
			border: 0;
			background: transparent;
		}
	}
</style>
