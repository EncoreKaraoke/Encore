<!-- ENC-NGNOW-004 (now.md now-b-next, -upafter, -up, -after, -failed; #5906): Now leads with your turn. Another song
  on stage is one row (its thumb, title, singer and transport); then your turn's heading and its action (WideTurn on
  Now: I'm ready, Start now, Find a song, Try again with Sing another and Pick another); then your song's block
  (YourSong): the deck turn's Key and Guide set ahead, or You're up's song with the room's own. Couldn't play has no
  block; after your song, the song that plays now follows whole. -->
<script lang="ts">
	import { party } from '$lib/party/store.svelte';
	import { capOf } from '$lib/client/drawer/controls';
	import { lockViewOf } from '$lib/client/host/lock';
	import { deckTurnId } from '$lib/client/turn/PartyDeck.svelte';
	import PartyNowCard from '$lib/client/drawer/PartyNowCard.svelte';
	import WideTurn from '$lib/client/wide/WideTurn.svelte';
	import type { TurnScreen } from '$lib/client/turn/turnState';
	import type { NowTurn } from './now-turn';
	import NowSound from './NowSound.svelte';
	import NowRange from './NowRange.svelte';
	import YourSong from './YourSong.svelte';

	let { shape, screen }: { shape: NowTurn; screen: TurnScreen } = $props();

	// Your next turn: the one told up after this (#6237), else On deck's. Partner not ready (now-up-partner) has none.
	const songTurn = $derived(
		shape === 'up'
			? screen === 'partner'
				? undefined
				: party.now?.turnId
			: shape === 'upafter'
				? (party.me?.upAfter?.turnId ?? deckTurnId() ?? undefined)
				: shape === 'next' || shape === 'prep'
					? (deckTurnId() ?? undefined)
					: undefined
	);
	const playing = $derived(!!party.now && (shape === 'next' || shape === 'prep' || shape === 'upafter'));

	// You're up: the song on stage is yours, so its Key and Guide are the room's live ones (PartyNowCard's `cap`).
	const cap = () =>
		capOf('sound', {
			online: party.connection === 'online',
			playing: !!party.now,
			started: party.room?.started !== false,
			part: party.now?.singer.singerId === party.me?.singerId ? 'singer' : 'partner',
			caps: party.me?.capabilities ?? {}
		});
	const lock = $derived(lockViewOf(party.room?.host ?? null, (id) => party.personView(id), party.serverNow()));
</script>

{#snippet live()}<NowSound cap={cap()} lock={lock} />{#if party.now}<NowRange
			range={party.songs.get(party.now.songId)?.range}
			keyShift={party.now.keyShift}
		/>{/if}{/snippet}

{#if playing}<PartyNowCard page slim />{/if}
<section class="turn" data-region="now-turn">
	<WideTurn shape={shape} screen={screen} on="now" onkeep={() => {}}>
		{#if songTurn}
			<YourSong
				turnId={songTurn}
				heading="p"
				brief={shape === 'upafter' || shape === 'up'}
				{...shape === 'up' ? { sound: live } : {}}
			/>
		{/if}
	</WideTurn>
</section>
<!-- After your song (now-b-after): Nice one and its actions, then the song that plays now, whole. -->
{#if shape === 'after' && party.now}<PartyNowCard page />{/if}

<style>
	/* The prototype's `.turn` then the song block: one column, `md` apart. */
	.turn {
		display: grid;
		gap: var(--enc-space-md);
		min-width: 0;
	}
</style>
