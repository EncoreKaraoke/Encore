<!-- G-20 The line in the drawer, from the store: Everyone (the waiting turns) or Mine (your own), each a C6 row whose
  grip, keyboard pick-up and swipe send `line.move`, `line.move-mine` and `line.remove` through the ops queue, applied
  at once with Undo on the ack (AR-22, AR-24). Who may do what is H-06's canFor; offline only your own song comes out,
  queued (AR-23). Mine's ⋯ adds G-21's Swap for another song (Discover in swap mode, as the failed row's Swap) and, on
  your next song, Let others go first. shortcut: no Save to playlist (G-15), no H-07 Play next or Remove the person, no
  duet invite banner (G-28), no first-open peek beyond C6's, and focus does not move after a removal; the wide panel is
  phase 5. -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import type { TurnId, TurnView } from '$lib/party/types';
	import { layout } from '$lib/client/layout.svelte';
	import { ops } from '$lib/client/shell/session';
	import { Button } from '$lib/components/ui/button';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import LineRow from '$lib/components/enc/line-row/LineRow.svelte';
	import { openLocked } from '$lib/client/host/locked.svelte';
	import type { RowMenuItem } from '$lib/components/enc/line-row/RowMenu.svelte';
	import People from '$lib/components/enc/icons/People.svelte';
	import Restart from '$lib/components/enc/icons/Restart.svelte';
	import { startSwap } from '$lib/client/songs/swap.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import TheLine from './TheLine.svelte';
	import { heldEntryId } from '$lib/contract/queue/on-deck-hold';
	import { canFor, canMine, everyoneIdsOf, isOut, mineIdsOf, mineSubOf, movedLine, someoneBehind } from './line';

	const online = $derived(party.connection === 'online');
	const caps = $derived(party.me?.capabilities ?? { line: 'yes' as const, people: 'yes' as const });
	const hostId = $derived(party.room?.host?.by.singerId ?? null);
	const host = $derived(hostId ? party.personView(hostId) : null);
	const lockedBy = $derived(caps.line === 'locked' && host ? host.firstName : null);
	const lock = $derived(lockedBy && host ? { by: host } : null);

	const views = (ids: TurnId[]) => ids.map((id) => party.turnView(id)).filter((v): v is TurnView => v !== null);
	const everyoneIds = $derived(everyoneIdsOf(party.lineOrder, party.turns));
	// The waiting order is the place, so a move applied at once numbers its rows before the server's deltas come.
	const everyone = $derived(views(everyoneIds).map((v, i) => (v.place === i + 1 ? v : { ...v, place: i + 1 })));
	const mineIds = $derived(mineIdsOf(party.lineOrder, party.turns));
	const mine = $derived(views(mineIds));
	const out = $derived(isOut(mineIds, party.turns));
	const firstRound = $derived.by(() => {
		const rounds = mineIds.map((id) => party.turns.get(id)).filter((x) => x && x.place != null);
		return rounds[0]?.round ?? 1;
	});

	// The On deck row, by the server's own rule (proposal 14): only its singer may move it.
	const held = $derived.by(() => {
		const next = party.nextUp;
		const turn = next && !next.again ? party.turns.get(next.turnId) : undefined;
		const entry = turn ? { id: turn.id, singerId: turn.singer.singerId } : null;
		return heldEntryId(entry, party.now?.singer.singerId, () => false);
	});

	const titleOf = (id: TurnId) => party.turnView(id)?.song.title ?? '';
	const partnerOf = (id: TurnId) => {
		const p = party.turns.get(id)?.partner;
		return p ? (party.people.get(p.singerId)?.firstName ?? null) : null;
	};
	const sub = (id: TurnId) => {
		const turn = party.turns.get(id);
		return turn ? mineSubOf(turn, firstRound, partnerOf(id)) : undefined;
	};

	/** A change to the line order, applied at once; the rollback puts the order back as it was. */
	const reorderTo = (next: TurnId[]) => () => {
		const before = party.lineOrder;
		party.lineOrder = next;
		return () => (party.lineOrder = before);
	};

	function move(id: TurnId, to: number): void {
		ops()?.run(
			{ op: 'line.move', turnId: id, toIndex: to },
			{ apply: reorderTo(movedLine(party.lineOrder, everyoneIds, id, to)), message: t.toast.lineMoved }
		);
	}

	function moveMine(id: TurnId, to: number): void {
		const title = titleOf(id);
		// D-38: your places in the line stay; which of your songs fills them is the server's answer, so the sentence is
		// read once its deltas are in.
		ops()?.run(
			{ op: 'line.move-mine', turnId: id, toMineIndex: to },
			{ message: () => t.toast.mineMoved(title, titleOf(party.myTurns[0] ?? '')) }
		);
	}

	function remove(id: TurnId, context: 'everyone' | 'mine'): void {
		const turn = party.turnView(id);
		if (!turn) return;
		const title = turn.song.title;
		const message =
			context === 'mine'
				? t.toast.mineRemoved(title)
				: turn.mine
					? t.line.removedYours(title)
					: t.line.removed(turn.singer.firstName, title);
		ops()?.run(
			{ op: 'line.remove', turnId: id },
			{ apply: reorderTo(party.lineOrder.filter((o) => o !== id)), message }
		);
	}

	/** G-21: behind the next someone else's turn that can play; nobody there says so and sends nothing (§6). */
	function letOthersFirst(id: TurnId): void {
		if (!someoneBehind(everyoneIds, party.turns, id)) return void toast.info(t.toast.mineLaterNobody);
		const before = party.turns.get(id)?.place ?? null;
		ops()?.run(
			{ op: 'line.let-others-first', turnId: id },
			{
				// The server judged nobody behind could play yet: your place stayed, and the toast says so.
				message: () => {
					const place = party.turns.get(id)?.place ?? null;
					return place === before || place === null ? t.toast.mineLaterNobody : t.toast.mineLater(place);
				}
			}
		);
	}

	/** G-21 §4: Mine's own items between Move down and Remove. Let others go first is on your next song in the line.
	 *  shortcut: no Save to playlist until G-15's sheet (#2016) can open from here. */
	const mineMenu =
		(i: number) =>
		(turn: TurnView): RowMenuItem[] => [
			{
				label: t.line.menuSwap,
				icon: Restart,
				disabled: !online,
				onselect: () => void startSwap(turn.id, turn.song.title)
			},
			...(i === 0 && turn.place != null
				? [{ label: t.line.menuLater, icon: People, disabled: !online, onselect: () => letOthersFirst(turn.id) }]
				: [])
		];

	function stepIn(): void {
		ops()?.run(
			{ op: 'line.step-in' },
			{ message: () => t.toast.mineBack(party.turns.get(party.myTurns[0] ?? '')?.place ?? 1) }
		);
	}

	// shortcut: Discover is at /discover until its switch PR (#2010); the drawer's entry is replaced, so Back from
	// Discover goes to the page under the drawer.
	const findSong = () => void goto(resolve('/discover'), { replaceState: true });
	const onlocked = () => openLocked('line');
</script>

<TheLine
	mineCount={mineIds.length}
	lockedBy={lockedBy}
	onlocked={onlocked}
	offline={!online && party.room !== null && layout.cardCompact}
	tvDown={online && party.tv !== 'ok'}
>
	<Loading pending={party.room === null} label={t.state.loading.generic} shape="rows" count={4}>
		{#if layout.lineView === 'everyone'}
			{#if everyone.length}
				<ol class="rows" data-view="everyone">
					{#each everyone as turn, i (turn.id)}
						<li>
							<LineRow
								turn={turn}
								context="everyone"
								can={canFor(turn.mine, caps, online, turn.id === held)}
								lock={lock}
								index={i}
								count={everyone.length}
								onmove={move}
								onremove={(id) => remove(id, 'everyone')}
							/>
						</li>
					{/each}
				</ol>
			{:else}
				<div class="empty"><p>{t.line.empty}</p></div>
			{/if}
		{:else if mine.length}
			{#if out}
				<div class="out" data-region="line-out">
					<p><b>{t.line.out}</b> {t.line.outKept}</p>
					<span
						><Button
							variant="secondary"
							size="tap"
							disabled={!online}
							disabledReason={t.state.offlineLine}
							onclick={stepIn}>{t.line.getBackIn}</Button
						></span
					>
				</div>
			{/if}
			<ol class="rows" data-view="mine">
				{#each mine as turn, i (turn.id)}
					<li>
						<LineRow
							turn={turn}
							context="mine"
							can={canMine(online)}
							laterLabel={sub(turn.id)}
							index={i}
							count={mine.length}
							onmove={moveMine}
							onremove={(id) => remove(id, 'mine')}
							onmenu={mineMenu(i)}
							onswap={(id) => void startSwap(id, turn.song.title)}
						/>
					</li>
				{/each}
			</ol>
			<Button variant="secondary" size="tap" block onclick={findSong}>{t.line.addAnother}</Button>
		{:else}
			<div class="empty">
				<p>{t.line.mineEmpty}</p>
				<span><Button variant="primary" size="action" onclick={findSong}>{t.line.findSong}</Button></span>
			</div>
		{/if}
	</Loading>
</TheLine>

<style>
	/* A swiped row's Remove is clipped at the list's edge, with room for its glow (G-20 §3). */
	.rows {
		display: grid;
		gap: var(--enc-space-2xs);
		margin: 0;
		padding: 0;
		list-style: none;
		overflow-x: clip;
		overflow-clip-margin: var(--enc-space-2xs);
	}
	.empty,
	.out {
		display: grid;
		gap: var(--enc-space-md);
		padding: var(--enc-space-xl);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-sunken);
		color: var(--enc-color-text-secondary);
	}
	.out {
		padding: var(--enc-space-md);
		border: 0;
	}
	.empty p,
	.out p {
		margin: 0;
	}
	.out b {
		color: var(--enc-color-text-primary);
	}
</style>
