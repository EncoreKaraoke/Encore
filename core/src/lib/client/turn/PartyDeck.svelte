<!-- G-23 On deck as the Now bar drawer's subpage (DL-BLD-205): Deck wired to the party store, as /turn once wired it.
  Your next turn, with its key, guide and I'm ready set here; Back shows the drawer's song card. Renders nothing while
  On deck has no turn to show (`deckTurnId`), and the drawer then shows its parts. -->
<script module lang="ts">
	import { party } from '$lib/party/store.svelte';
	import { deckTurnOf } from './turnState';

	/** The turn On deck shows, or null: the drawer asks it to choose its part. */
	export const deckTurnId = (): string | null =>
		deckTurnOf({
			me: party.me?.singerId,
			now: party.now,
			turns: party.turns,
			lineOrder: party.lineOrder,
			people: party.people,
			nextUp: party.nextUp,
			myTurns: party.myTurns
		});
</script>

<script lang="ts">
	import { t } from '$lib/copy';
	import { toast } from '$lib/components/enc/toast/toast';
	import { COALESCE_MS, ops } from '$lib/client/shell/session';
	import { deckBack } from '$lib/client/shell/history.svelte';
	import { connectionBanner } from '$lib/client/state/useConnectionBanner.svelte';
	import { letOthersFirst } from '$lib/client/drawer/line';
	import { startSwap } from '$lib/client/songs/swap.svelte';
	import type { Turn } from '$lib/party/phone-view';
	import Deck from './Deck.svelte';
	import { deckPrefsOf, deckWhen, noGuideOf } from './deck';

	const offline = $derived(connectionBanner.showFor === 'offline');
	const deckId = $derived(deckTurnId() ?? undefined);
	const deckTurn = $derived(deckId ? party.turns.get(deckId) : undefined);
	const deckView = $derived(deckId ? party.turnView(deckId) : null);
	const me = $derived(party.me ? party.personView(party.me.singerId) : null);
	/** This phone is the deck turn's joined partner, not its singer (D-07). */
	const deckPartner = $derived(
		deckTurn?.duet?.state === 'joined' && !!deckView && deckView.singer.id !== party.me?.singerId
	);
	const deckMate = $derived.by(() => {
		const tv = deckView;
		if (!tv || deckTurn?.duet?.state !== 'joined') return null;
		return tv.singer.id === party.me?.singerId ? tv.partner : tv.singer;
	});
	const stage = $derived.by(() => {
		const n = party.now;
		const s = n && party.personView(n.singer.singerId);
		const title = n ? party.songView(n.songId)?.title : undefined;
		return s && title ? { singer: s.firstName, title } : null;
	});
	const deckWhenLine = $derived(deckWhen(stage, deckTurn?.etaMin ?? null));
	/** Applies `patch` to the deck turn at once; the rollback puts it back (AR-22). */
	const patchDeck = (patch: Partial<Turn>) => () => (deckId ? party.patchTurn(deckId, patch) : () => {});
	/** §6: key and guide go together in `turn.prefs` (D-04), shown at once. */
	// Your latest step, shown until its own delta is in: the delta for the step before it can still sit in the
	// coalescing window and would step the readout back under your thumb (FRONTEND.md: an optimistic value may not move).
	type DeckPrefs = { keyShift: number; guideLevel: number; guidePreset: number | null };
	let prefsTap = $state<(DeckPrefs & { id: string; n: number }) | null>(null);
	let prefsN = 0;
	const deckPrefs = $derived<DeckPrefs>(
		prefsTap && prefsTap.id === deckId
			? prefsTap
			: {
					keyShift: deckTurn?.keyShift ?? 0,
					guideLevel: deckTurn?.guideLevel ?? 0,
					guidePreset: deckTurn?.guidePreset ?? null
				}
	);
	function setPrefs(change: Parameters<typeof deckPrefsOf>[1]): void {
		if (!deckId) return;
		const { keyShift, guideLevel: guidePreset } = deckPrefsOf(deckPrefs, change);
		// A key change leaves the guide as it plays: the room's default while the turn has no preset of its own.
		const shown = { keyShift, guideLevel: guidePreset ?? deckPrefs.guideLevel, guidePreset };
		const n = ++prefsN;
		const done = () => void (prefsTap?.n === n && (prefsTap = null));
		const sent = ops()?.run(
			{ op: 'turn.prefs', turnId: deckId, keyShift, guideLevel: guidePreset },
			{
				apply: patchDeck(shown),
				// Landed: its delta is in within one window. Refused: rolled back, so the store's value is the truth again.
				onSettled: (ok) => (ok ? setTimeout(done, COALESCE_MS) : done())
			}
		);
		if (sent) prefsTap = { id: deckId, ...shown, n };
	}
	// An op in flight when the socket drops never settles: the store's value, from the resync, is the truth again.
	$effect(() => {
		if (offline) prefsTap = null;
	});
	let readyPending = $state(false);
	function setReady(ready: boolean): void {
		if (!deckId || readyPending) return;
		readyPending = true;
		const sent = ops()?.run(
			{ op: 'turn.ready', turnId: deckId, ready },
			{
				apply: patchDeck({ ready }),
				...(ready ? { message: t.chips.tag.ready } : {}),
				onSettled: () => void (readyPending = false)
			}
		);
		if (!sent) readyPending = false;
	}
	let waitPending = false;
	/** §6: behind the next turn that can play, the server judging which (G-21); with nobody behind it says so and
	 *  sends nothing. The drawer shows its song card once you're no longer next. */
	function waitLater(): void {
		if (!deckId || waitPending) return;
		waitPending = true;
		const sent = letOthersFirst(
			deckId,
			party,
			(op, o) => ops()?.run(op, o),
			(s) => toast.info(s),
			() => void (waitPending = false)
		);
		if (!sent) waitPending = false;
	}
	function singSolo(): void {
		if (deckId) ops()?.run({ op: 'duet.leave', turnId: deckId }, { message: t.toast.soloOpen });
	}
	/** #5339: a joined partner's way out of the duet, where the singer's card has Leave the line (03 D-07). */
	function dropOut(): void {
		if (deckId) ops()?.run({ op: 'duet.leave', turnId: deckId });
	}
	/** §6: your songs are kept; Undo steps you back in. */
	function stepOut(): void {
		ops()?.run({ op: 'line.step-out' }, { message: t.toast.leftLine, inverse: { op: 'line.step-in' } });
	}
</script>

{#if deckId && deckTurn && deckView && me}
	{#key deckId}
		<Deck
			turnId={deckId}
			me={me}
			mate={deckMate}
			partner={deckPartner}
			song={deckView.song}
			when={deckWhenLine}
			keyShift={deckPrefs.keyShift}
			keyReady={deckTurn.madeKey !== undefined && deckTurn.madeKey === deckPrefs.keyShift}
			keyChange={party.keyChange}
			keyUnmade={!!deckTurn.keyUnmade && deckTurn.keyShift === deckPrefs.keyShift}
			guideLevel={deckPrefs.guideLevel}
			noGuide={noGuideOf(party.songs.get(deckTurn.songId))}
			ready={deckTurn.ready}
			waitingFor={stage?.singer ?? null}
			open={deckTurn.duet?.state === 'open'}
			preparing={deckTurn.status === 'preparing'}
			offline={offline}
			readyPending={readyPending}
			onkey={(k) => setPrefs({ keyShift: k })}
			onguide={(g) => setPrefs({ guideLevel: g })}
			onready={setReady}
			onlater={waitLater}
			onsolo={singSolo}
			onleave={deckPartner ? dropOut : stepOut}
			onswap={() => void startSwap(deckId, deckView.song.title)}
			onback={deckBack}
		/>
	{/key}
{/if}
