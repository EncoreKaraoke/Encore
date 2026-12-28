<!-- ENC-NGYOU-001 (you.md §2, AT-YOU-02): the duet invite waiting on you as a row over Tonight, answered in place with
  Decline and Accept (answer.ts, as the sheet and the wide Line answer it). One that runs out says so where it was. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { Button } from '$lib/components/ui/button';
	import { askerOf, firstInvite, ranOutOf, turnOrStage } from '$lib/client/duet/duet';
	import { acceptInvite, declineInvite, spotOf } from '$lib/client/duet/answer';
	import { durations } from '$lib/design/tokens';

	const tn = t.you.tonight;
	/** After the toast, the time `duet.decline` takes to come back as the invite gone. */
	const DECLINE_SETTLE_MS = 2_000;
	const online = $derived(party.connection === 'online');
	const invite = $derived(firstInvite(party.lineOrder, party.turns, party.me?.singerId, party.now));
	const view = $derived.by(() => {
		const singer = invite && party.personView(askerOf(invite));
		const song = invite && party.songView(invite.songId);
		if (!invite || !singer || !song) return null;
		// An ask (#4515) is on your own turn: the place is yours, so it is left out.
		const place = invite.duet?.asked ? null : spotOf(invite.id);
		return {
			id: invite.id,
			name: singer.firstName,
			title: song.title,
			sub: tn.inviteSub(song.title, singer.firstName, place, invite.etaMin ?? null)
		};
	});

	let answering = $state(false);
	function accept(): void {
		const v = view;
		if (!v || answering) return;
		answering = true;
		acceptInvite(v.id, v.title, v.name, { expired: () => {}, settled: () => (answering = false) });
	}
	// Decline is held for its toast's Undo (answer.ts): the row goes at once, and comes back only if the invite is
	// still waiting once the toast has gone (Undo taken).
	let declined = $state<string | null>(null);
	function decline(): void {
		const v = view;
		if (!v) return;
		declineInvite(v.id, v.name);
		declined = v.id;
		setTimeout(() => {
			if (declined === v.id) declined = null;
		}, durations.toast + DECLINE_SETTLE_MS);
	}

	// The invite gone at its end with no answer ran out (duet.ts `ranOutOf`, as the sheet judges it); a join or a
	// removal isn't.
	let last: { turnId: string; endsAt: number; name: string } | null = null;
	let ranOut = $state<string | null>(null);
	$effect(() => {
		const v = view;
		if (v) {
			const at = invite?.duet?.expiresAt ? Date.parse(invite.duet.expiresAt) : NaN;
			last = { turnId: v.id, endsAt: at, name: v.name };
			ranOut = null;
			return;
		}
		const was = last;
		last = null;
		if (was && ranOutOf(turnOrStage(party.turns, was.turnId, party.now), was.endsAt, party.serverNow()))
			ranOut = was.name;
	});
</script>

{#if view && declined !== view.id}
	<div class="invite" data-region="you-invite">
		<p><b>{t.line.invite(view.name)}</b><small>{view.sub}</small></p>
		<Button variant="secondary" size="mini" offline={!online} onclick={decline}>{t.wide.decline}</Button>
		<Button variant="primary" size="mini" offline={!online} loading={answering} onclick={accept}
			>{t.host.invite.accept}</Button
		>
	</div>
{:else if ranOut}
	<p class="strip" role="status" data-region="you-invite-ran-out">{tn.ranOut(ranOut)}</p>
{/if}

<style>
	.invite {
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		padding-block: var(--enc-space-xs);
		border-bottom: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.invite p {
		display: grid;
		flex: 1;
		min-width: 0;
		margin: 0;
	}
	.invite b {
		font-weight: var(--enc-font-weight-semibold);
	}
	.invite small,
	.strip {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.strip {
		margin: 0;
		padding-block: var(--enc-space-xs);
		border-bottom: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
</style>
