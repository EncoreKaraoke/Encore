<!-- C1c in the A-03 gallery (DS-25): every NowCard state 02 C1c and C-DRW-05 list, on the drawer's surface. -->
<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'C1c', title: 'NowCard', surfaces: ['app'] };
</script>

<script lang="ts">
	import type { Capability, NowView, PersonView, Slot } from '$lib/party/types';
	import { onMount } from 'svelte';
	import { t } from '$lib/copy';
	import NowCard from './NowCard.svelte';

	// `live`: the clock ticks and a cheer lands every 3 s, so the progress ease and the ripple's ring can be seen.
	let tick = $state(0);
	onMount(() => {
		const id = setInterval(() => tick++, 1000);
		return () => clearInterval(id);
	});

	// Fixture data, not copy: the demo night.
	const person = (id: string, name: string, slot: Slot): PersonView => ({
		id,
		name,
		firstName: name,
		slot,
		here: true,
		away: false,
		isHost: false,
		joinedAt: '2026-12-04T20:00:00Z',
		sungTonight: 1
	});
	const theo = person('p-theo', 'Theo', 2);
	const priya = person('p-priya', 'Priya', 5);
	const me = person('p-me', 'Sam', 7);
	const now = (
		singer: PersonView,
		partner: PersonView | null,
		title: string,
		artist: string,
		state: NowView['state'] = 'playing'
	): NowView => ({
		turnId: `t-${singer.id}`,
		singer,
		partner,
		song: {
			id: title.toLowerCase().replace(/\W+/g, '-'),
			title,
			artist,
			durationSec: 222,
			state: 'ready',
			duet: !!partner,
			signColour: 'pink',
			tags: []
		},
		state,
		startedAt: '2026-12-04T21:00:00Z',
		positionSec: 84,
		positionAt: '2026-12-04T21:01:24Z',
		durationSec: 222,
		keyShift: 0,
		guideLevel: null,
		lyricsUrl: null,
		canKey: false
	});

	const noop = () => {};
	const caps = (cap: Capability) => ({ canRestart: cap, canPause: cap, canSkip: cap });
	const on = { onrestart: noop, ontogglepause: noop, onskip: noop, onlocked: noop };
	const yes = { ...caps('yes'), ...on };
	const offline = { ...caps('offline'), ...on, disabledReason: t.state.offlineLine };
	const preParty = { ...caps('none'), ...on };
	const base = { elapsedSec: 84, mine: false, onreact: noop, onfind: noop, onsetup: noop, onexpand: noop };

	const brightside = now(theo, null, 'Mr Brightside', 'The Killers');
	const valerie = now(me, null, 'Valerie', 'Amy Winehouse');
	const states = [
		{ id: 'playing', props: { ...base, now: brightside, names: 'Theo', playback: yes } },
		{
			id: 'paused',
			props: { ...base, now: now(theo, null, 'Mr Brightside', 'The Killers', 'paused'), names: 'Theo', playback: yes }
		},
		{
			id: 'duet',
			props: {
				...base,
				now: now(theo, priya, 'Shallow', 'Lady Gaga & Bradley Cooper'),
				names: 'Theo + Priya',
				playback: yes
			}
		},
		{
			id: 'mine-quiet',
			props: { ...base, mine: true, now: now(me, null, 'Valerie', 'Amy Winehouse'), names: 'You', playback: yes }
		},
		{
			id: 'mine-cheered',
			props: {
				...base,
				mine: true,
				now: now(me, null, 'Valerie', 'Amy Winehouse'),
				names: 'You',
				cheers: { count: 4, names: t.cheer.names('Jo', 'Priya') },
				playback: yes
			}
		},
		// Offline, PartyNowCard disables the reactions too (#5100).
		{
			id: 'offline',
			props: { ...base, now: brightside, names: 'Theo', playback: offline, reactions: 'offline' as const }
		},
		// The room's reactions off (no cheer control), and a reaction from the room pulsing on Clap.
		{
			id: 'reactions-off',
			props: { ...base, now: brightside, names: 'Theo', playback: yes, reactions: 'off' as const }
		},
		{
			id: 'room-pulse',
			props: { ...base, now: brightside, names: 'Theo', playback: yes, roomReaction: 'clap' as const }
		},
		{ id: 'nothing', props: { ...base, now: null, names: '', playback: yes } },
		// Up next with Play: the host can start it.
		{
			id: 'up-next-play',
			props: { ...base, now: null, names: '', upNext: { names: 'Priya', many: false }, playback: yes, onplay: noop }
		},
		{
			id: 'nothing-up-next',
			props: { ...base, now: null, names: '', upNext: { names: 'Priya', many: false }, playback: yes }
		},
		{ id: 'pre-party', props: { ...base, now: null, names: '', pre: true, toFix: 2, playback: preParty } },
		{ id: 'compact', props: { ...base, compact: true, now: brightside, names: 'Theo', playback: yes } },
		{
			id: 'compact-mine',
			props: {
				...base,
				compact: true,
				mine: true,
				now: now(me, null, 'Valerie', 'Amy Winehouse'),
				names: 'You',
				playback: yes
			}
		}
	];
</script>

<div class="states">
	{#each states as s (s.id)}
		<div class="surface" data-state-name={s.id}>
			<NowCard {...s.props} />
		</div>
	{/each}
	<div class="surface" data-state-name="live">
		<NowCard
			{...base}
			mine
			now={valerie}
			names="You"
			elapsedSec={84 + tick}
			cheers={{ count: 2 + Math.floor(tick / 3), names: t.cheer.names('Jo', 'Priya') }}
			playback={yes}
		/>
	</div>
</div>

<style>
	.states {
		display: grid;
		gap: var(--enc-space-lg);
		max-width: calc(var(--enc-size-phone) - 2 * var(--enc-space-base));
	}
	/* The drawer's own surface, so the duet ring reads as it does there. */
	.surface {
		padding: var(--enc-space-base);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
	}
</style>
