<!-- G-28 Sing together, the invite's answer at `/duet/[mediaId]?invite=…`: who asked, the song, and when their turn
  is; Sing with sends `duet.accept`, Not this time `duet.decline`. An invite that is gone (run out, answered, the
  turn removed, answered on your other phone) is the No invites state. Offline both dim, and a tap says why (lean P3).
  The time left is the kit's CountdownChip; at 0:00 no answer counts as Not this time, so the sheet closes with its
  toast (core plays the turn solo and tells the inviter the same, duet-expiry.ts). -->
<script lang="ts" module>
	/** Declines held for their toast's Undo, by turn; outlives the sheet, so a yes from a reopened one cancels it. */
	// Plain bookkeeping, never rendered.
	const held: Record<string, ReturnType<typeof setTimeout>> = {};
	function release(turnId: string): void {
		clearTimeout(held[turnId]);
		delete held[turnId];
	}
</script>

<script lang="ts">
	import { t, ord } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { durations } from '$lib/design/tokens';
	import { Button } from '$lib/components/ui/button';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import Duet from '$lib/components/enc/icons/Duet.svelte';
	import CountdownChip from '$lib/components/enc/disclosure/CountdownChip.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { ops } from '$lib/client/shell/session';
	import { acceptRefusal, askerOf, inviteFor, ranOutOf, turnOrStage } from './duet';
	import { lineSpotOf } from '$lib/client/turn/waiting';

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
	// #5134: round 2 on has no server place (D-25); the line's index stands in, never "1st".
	const spotOf = (turnId: string) => lineSpotOf(party.lineOrder, party.turns, turnId) ?? 1;
	let answering = $state(false);

	function yes(): void {
		if (!live || answering) return;
		answering = true;
		const turnId = live.id;
		// A no held from a moment ago is taken back by this yes.
		release(turnId);
		const title = song?.title ?? '';
		const who = name;
		ops()?.run(
			{ op: 'duet.accept', turnId },
			{
				// Read on the ack: the place the duet now has in the line.
				message: () =>
					party.now?.turnId === turnId ? t.toast.duet.yesNow(who) : t.toast.duet.yes(title, who, spotOf(turnId)),
				// Read before `onSettled`'s close: `stale` is the run-out line alone; another refusal toasts and stays.
				refusalCopy: (code) => acceptRefusal(code, () => (expired = true)),
				onSettled: (ok) => {
					answering = false;
					// Joined: the invite going now is the join, never a run-out.
					if (ok) ended = true;
					if (ok) onclose();
				}
			}
		);
	}

	/** Not this time: held on this phone while its toast shows, so Undo takes it back before the inviter hears it;
	 *  then `duet.decline` goes (§6), unless the invite is gone by then (a yes since, or it ran out), which needs no
	 *  answer. A phone closed in that window leaves it to run out, which reads the same. */
	function no(): void {
		if (!live) return;
		const turnId = live.id;
		release(turnId);
		held[turnId] = setTimeout(() => {
			delete held[turnId];
			if (inviteFor(party.turns, turnId, party.me?.singerId, party.serverNow(), party.now))
				ops()?.run({ op: 'duet.decline', turnId });
		}, durations.toast);
		toast.undo(t.toast.duet.toldNo(name), { kind: 'local', run: () => release(turnId), offline: true });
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
	<!-- eslint-disable-next-line encore-c8/enc-button-props -- off only while its own Sing with is on its way (the spinner); offline's why is P3's tap -->
	<Button variant="primary" size="action" block loading={answering} disabled={answering} offline={!online} onclick={yes}
		><Duet aria-hidden="true" />{t.duet.invite.yes(name)}</Button
	>
	<!-- eslint-disable-next-line encore-c8/enc-button-props -- off only while Sing with beside it is on its way; offline's why is P3's tap -->
	<Button variant="quiet" size="action" block disabled={answering} offline={!online} onclick={no}
		>{t.duet.invite.no}</Button
	>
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
