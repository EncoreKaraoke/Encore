<!-- G-28 Sing together, Who with: ask one person here to sing this song with you, or post it as an open duet. One
  pick (tap again to clear); the footer shows only once something is picked, and its Send or Post adds the song with
  that ask in one `line.add` (D-04, D-07), then the sheet closes and the toast follows the ack. Offline both wait
  disabled with the reason (not queued, AR-23). Loaded only when it opens (AR-08). -->
<script lang="ts">
	import { tick } from 'svelte';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import type { ApiError, ApiOk, SongDetail } from '$lib/contract';
	import { Button } from '$lib/components/ui/button';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import Duet from '$lib/components/enc/icons/Duet.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { ops } from '$lib/client/shell/session';
	import WhoRow from './WhoRow.svelte';
	import { askOf, whoOf, type DuetPick } from './duet';
	import { uuid } from '$lib/uuid';

	let { id, onclose }: { id: string; onclose: () => void } = $props();

	// The song: the store's copy when it has one (live), else the detail's (D-36).
	$effect(() => party.hold([id]));
	let fetched = $state<{ title: string; artist: string } | null>(null);
	$effect(() => {
		const asked = id;
		if (party.songs.has(asked)) return;
		void fetch(`/api/songs/${encodeURIComponent(asked)}`)
			.then((r) => r.json() as Promise<ApiOk<SongDetail> | ApiError>)
			.then((b) => {
				if (b.ok && asked === id) fetched = { title: b.data.song.title, artist: b.data.song.artist };
			})
			.catch(() => {});
	});
	const song = $derived(party.songs.get(id) ?? fetched);

	const people = $derived(whoOf(party.people.values(), party.me?.singerId, party.now));
	const views = $derived(people.map((p) => party.personView(p.singerId)).filter((v) => v !== null));
	/** The rows in order: the open call first, then each person. */
	const keys = $derived<Exclude<DuetPick, null>[]>(['open', ...views.map((v) => v.id)]);

	let pick = $state<DuetPick>(null);
	// Someone who leaves is no longer a pick.
	$effect(() => {
		if (pick && !keys.includes(pick)) pick = null;
	});
	/** The row the group's one tab stop is on; arrows move it, Space picks (§6). */
	let cursor = $state(0);
	let group = $state<HTMLElement | null>(null);
	const picked = $derived(pick === 'open' ? null : (views.find((v) => v.id === pick) ?? null));

	function choose(key: Exclude<DuetPick, null>): void {
		pick = pick === key ? null : key;
		cursor = keys.indexOf(key);
	}
	function onKey(e: KeyboardEvent): void {
		const step =
			e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
		if (!step) return;
		e.preventDefault();
		cursor = (cursor + step + keys.length) % keys.length;
		void tick().then(() => group?.querySelectorAll<HTMLElement>('[role="radio"]')[cursor]?.focus());
	}

	const online = $derived(party.connection === 'online');
	let sending = $state(false);
	const mine = $derived(party.myTurns.some((tid) => party.turns.get(tid)?.songId === id));

	function send(): void {
		if (!pick || !song || sending) return;
		// §5: a song already in your songs says so and the sheet closes, sending nothing.
		if (mine) {
			toast.info(t.toast.add.dup);
			return onclose();
		}
		sending = true;
		const title = song.title;
		const message =
			pick === 'open'
				? t.toast.duet.posted(party.people.get(party.me?.singerId ?? '')?.firstName ?? party.me?.name ?? '', title)
				: t.toast.duet.inviteSent(picked?.firstName ?? '', title);
		ops()?.run({ op: 'line.add', turnId: uuid(), songId: id, partner: askOf(pick) }, { title, message });
		onclose();
	}
</script>

<ResponsiveSheet
	open={true}
	title={t.duet.who.title}
	subtitle={song ? t.duet.who.sub(song.title, song.artist) : undefined}
	size="tall"
	aria-label={t.duet.who.label}
	data-ui="enc"
	data-region="duet-sheet"
	onclose={onclose}
	footer={pick ? footer : undefined}
>
	<Loading pending={party.room === null} label={t.state.loading.generic} shape="rows" count={3} sub={false}>
		<div
			class="picks"
			role="radiogroup"
			aria-label={t.duet.who.group}
			bind:this={group}
			tabindex="-1"
			onkeydown={onKey}
		>
			<WhoRow person={null} checked={pick === 'open'} focusable={cursor === 0} onpick={() => choose('open')} />
			{#each views as person, i (person.id)}
				<WhoRow
					person={person}
					checked={pick === person.id}
					focusable={cursor === i + 1}
					onpick={() => choose(person.id)}
				/>
			{/each}
		</div>
		{#if !views.length}<p class="small">{t.duet.who.empty}</p>{/if}
		<p class="small">{t.duet.soloNote}</p>
	</Loading>
</ResponsiveSheet>

{#snippet footer()}
	<Button
		variant="primary"
		size="action"
		block
		loading={sending}
		disabled={!online || sending}
		disabledReason={online ? undefined : t.state.conn.wait}
		onclick={send}
		><Duet aria-hidden="true" />{pick === 'open'
			? t.duet.who.postOpen
			: t.duet.who.send(picked?.firstName ?? '')}</Button
	>
{/snippet}

<style>
	.picks {
		display: grid;
		gap: var(--enc-space-2xs);
		outline: none;
	}
	/* Each line sits `base` under what's above it, as the prototype's `.sbody` gap. */
	.small {
		margin: var(--enc-space-base) 0 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
</style>
