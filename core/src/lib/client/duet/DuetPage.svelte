<!-- ENC-NGSR-004 Sing it with someone on the phone (search.md `duet-who`, `duet-sent`; G-28's logic, DuetState): a page
  the song menu pushes. The song heads it; under Who with, each person here is a flat row, name over "here now", then
  the open call. One tap asks: the row waits on the server, then the page says the invite went, with Ask someone else
  to pick again; the toast keeps its Undo. A song already in your songs says so and sends nothing (§5). Offline the
  rows dim with the reason; a tap that beats the dim waits on this phone (AR-23) and the row stops waiting. Back goes
  where it came from; on a cold load, to the song's page. -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import EncPushPage from '$lib/client/shell/push/EncPushPage.svelte';
	import SongPushHead from '$lib/client/song/SongPushHead.svelte';
	import { Button } from '$lib/components/ui/button';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import { DuetState, type Ask } from './duet-state.svelte';

	/** `turn`: your song already in the line (Your song on the canvas), so the ask goes on it, as the sheet's. */
	let { id, turn }: { id: string; turn?: string } = $props();
	const duet = new DuetState(() => id);
	const song = $derived(duet.song);

	/** What the page says once an ask has landed: the person's first name, or the open call's line. */
	let sent = $state<string | null>(null);

	function ask(pick: Ask): Promise<void> {
		const title = song?.title ?? '';
		const said =
			pick === 'open'
				? t.toast.duet.posted(party.people.get(party.me?.singerId ?? '')?.firstName ?? party.me?.name ?? '', title)
				: t.toast.host.inviteSent(duet.personOf(pick)?.firstName ?? '');
		return new Promise<void>((done) => {
			const went = duet.send(pick, {
				turn,
				onSettled: (ok) => {
					if (ok) sent = said;
					done();
				}
			});
			// Not sent (a socket that dropped before the dim queues it, AR-23): nothing settles, so the row stops waiting.
			if (went !== 'sent') done();
		});
	}
</script>

<EncPushPage
	title={song?.title ?? t.duet.who.label}
	parent={resolve('/(client)/search/song/[mediaId]', { mediaId: id })}
>
	{#snippet header()}<SongPushHead song={song} fallback={t.duet.who.label} />{/snippet}
	<div class="body" data-screen="G-28" data-region="duet-page">
		{#if sent}
			<div class="sent" data-region="duet-sent">
				<p role="status"><Check aria-hidden="true" />{sent}</p>
				<span><Button variant="secondary" size="tap" onclick={() => (sent = null)}>{t.duet.askElse}</Button></span>
			</div>
		{:else}
			<Loading pending={party.room === null} label={t.state.loading.generic} shape="rows" count={3} sub={false}>
				<SettingsGroup flat title={t.duet.who.group} level={2}>
					{#each duet.views as person (person.id)}
						<SettingsRow
							label={person.firstName}
							helper={person.away ? undefined : t.duet.who.here}
							offline={!duet.online}
							control={{ kind: 'action', chevron: true, onselect: () => ask(person.id) }}
						/>
					{/each}
					<SettingsRow
						label={t.duet.who.open}
						offline={!duet.online}
						control={{ kind: 'action', chevron: true, onselect: () => ask('open') }}
					/>
				</SettingsGroup>
				{#if !duet.views.length}<p class="small">{t.duet.who.empty}</p>{/if}
			</Loading>
		{/if}
	</div>
</EncPushPage>

<style>
	.body {
		display: grid;
		gap: var(--enc-space-base);
		min-width: 0;
	}
	.sent {
		display: grid;
		justify-items: start;
		gap: var(--enc-space-md);
		padding-inline: var(--enc-space-base);
	}
	.sent p {
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		margin: 0;
		font-size: var(--enc-font-size-phone-body);
		color: var(--enc-color-text-primary);
		overflow-wrap: anywhere;
	}
	.sent p :global(svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-status-ok-fg);
	}
	.small {
		margin: 0;
		padding-inline: var(--enc-space-base);
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
</style>
