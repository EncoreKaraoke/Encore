<!-- C1 in the A-03 gallery (DS-25): every pill state 02 C1 lists, one case per overlapping line-2 pair, and one whole
  bar (pill + tab bar) that owns --dock-h, with a field to raise the keyboard. -->
<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'C1', title: 'Now bar', surfaces: ['app'] };
</script>

<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import type { MyStatus, NowView, PersonView, Slot } from '$lib/party/types';
	import { t } from '$lib/copy';
	import NowPill from './NowPill.svelte';
	import NowBar from './NowBar.svelte';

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
	const song = (singer: PersonView, title: string, partner: PersonView | null = null): NowView => ({
		turnId: `t-${singer.id}`,
		singer,
		partner,
		song: {
			id: title.toLowerCase().replace(/\W+/g, '-'),
			title,
			artist: 'The Killers',
			durationSec: 222,
			state: 'ready',
			duet: !!partner,
			signColour: 'pink',
			tags: []
		},
		state: 'playing',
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
	const brightside = song(theo, 'Mr Brightside');
	const browsing: MyStatus = { kind: 'browsing' };
	const third: MyStatus = { kind: 'in-line', place: 3, etaMin: 10 };
	const next: MyStatus = { kind: 'next', place: 1 };
	const singing: MyStatus = { kind: 'singing', leftSec: 134 };
	type Pill = ComponentProps<typeof NowPill>;
	const base: Pill = {
		now: brightside,
		me: browsing,
		room: { started: true, toFix: 0 },
		paused: false,
		connection: 'online',
		tv: 'ok',
		newDot: false,
		hint: 'none',
		elapsedSec: 84,
		// As PartyNowBar always passes them: the wide strip's "Next: Jo" and the icon rail's party name.
		party: 'Friday night',
		nextName: 'Jo',
		onopen: noop,
		oncheer: noop,
		onready: noop,
		onpause: noop
	};
	const pre = { now: null, room: { started: false, toFix: 2 } };
	// C-NOW-01's one truncation case: a long name and a long title, cut with "…".
	const anneMarie = person('p-am', 'Anne-Marie Kowalczyk', 9);
	const long = song(anneMarie, 'I’d Do Anything for Love (But I Won’t Do That)');
	const failedNow: NowView = { ...brightside, state: 'failed' };
	const zombie = song(priya, 'Zombie');
	const lee = person('p-lee', 'Lee', 3);
	const maya = person('p-maya', 'Maya', 4);
	const sixth: MyStatus = { kind: 'in-line', place: 6 };

	const states: { id: string; props: Pill }[] = [
		{ id: 'browsing', props: base },
		{ id: 'in-line', props: { ...base, me: third } },
		{ id: 'next', props: { ...base, me: next } },
		{ id: 'singing', props: { ...base, now: song(me, 'Valerie'), me: singing } },
		// #5495: the duet partner's mini-bar.
		{ id: 'singing-partner', props: { ...base, now: song(theo, 'Shallow', me), meId: me.id, me: singing } },
		// NG-037's table (rules.md § Mini-player rule): the rows the cases above don't cover.
		{ id: 'next-song', props: { ...base, now: zombie, me: next, mySong: 'Purple Rain' } },
		{
			id: 'up-gap',
			props: { ...base, now: { ...song(me, 'Purple Rain'), state: 'intro' }, meId: me.id, me: singing, startsInSec: 8 }
		},
		{ id: 'after-mine', props: { ...base, now: song(lee, 'Toxic'), me: sixth, justSang: true, mySong: 'Jolene' } },
		// Your next song can't be made, over Dancing Queen: the line row's words (D-11).
		{ id: 'failed-playing', props: { ...base, now: song(maya, 'Dancing Queen'), me: { ...next, problem: 'failed' } } },
		{ id: 'failed-gap', props: { ...base, now: { ...song(me, 'Purple Rain'), state: 'failed' }, meId: me.id } },
		// AT-SH-04: your long-titled song failed on stage; at 360 the title ellipsizes, never the status (NG-056).
		{
			id: 'failed-long',
			props: { ...base, now: { ...song(me, long.song.title), state: 'failed' }, meId: me.id }
		},
		{ id: 'nobody', props: { ...base, now: null } },
		{ id: 'pre-setup', props: { ...base, ...pre } },
		{ id: 'pre-ready', props: { ...base, now: null, room: { started: false, toFix: 0 } } },
		{ id: 'paused', props: { ...base, paused: true, me: third } },
		{ id: 'out', props: { ...base, me: { kind: 'out' } } },
		{ id: 'duet', props: { ...base, now: song(theo, 'Shallow', priya) } },
		// The duet partner's own phone: "You + Theo".
		{ id: 'duet-partner', props: { ...base, now: song(theo, 'Shallow', me), meId: me.id } },
		{ id: 'long-name', props: { ...base, now: long } },
		{ id: 'next-failed', props: { ...base, me: { ...next, problem: 'failed' } } },
		{ id: 'next-held', props: { ...base, me: { ...next, problem: 'held' } } },
		// Reactions off in Room settings: no Clap.
		{ id: 'reactions-off', props: { ...base, reactions: false } },
		{ id: 'on-turn', props: { ...base, me: third, room: { started: true, toFix: 0, onTurn: true } } },
		{ id: 'on-hub', props: { ...base, ...pre, room: { started: false, toFix: 2, onHub: true } } },
		{ id: 'now-failed', props: { ...base, now: failedNow } },
		{ id: 'offline', props: { ...base, connection: 'reconnecting' } },
		{ id: 'offline-in-line', props: { ...base, connection: 'reconnecting', me: third, paused: true } },
		{ id: 'tv-reconnecting', props: { ...base, tv: 'reconnecting', paused: true } },
		{ id: 'back', props: { ...base, connection: 'back', me: third } },
		{ id: 'new-dot', props: { ...base, me: third, newDot: true, newReason: t.nowbar.dot.lock('Alex', 1, false) } },
		{ id: 'hint', props: { ...base, me: third, hint: 'line' } },
		{ id: 'hint-playing', props: { ...base, me: third, hint: 'playing' } },
		// "You're next" keeps its line 2: no hint over it.
		{ id: 'hint-next', props: { ...base, me: next, hint: 'line' } },
		// One case per overlapping line-2 pair (DL-BLD-09): the higher one shows.
		{ id: 'pair-offline-tv', props: { ...base, connection: 'reconnecting', tv: 'reconnecting', me: third } },
		{
			id: 'pair-offline-singing',
			props: { ...base, now: song(me, 'Valerie'), connection: 'reconnecting', me: singing }
		},
		{ id: 'pair-tv-singing', props: { ...base, now: song(me, 'Valerie'), tv: 'reconnecting', me: singing } },
		{ id: 'pair-tv-next', props: { ...base, tv: 'reconnecting', me: next } },
		{ id: 'pair-singing-next', props: { ...base, now: song(me, 'Valerie'), me: { ...singing, place: 1 } } },
		{ id: 'pair-in-line-pre', props: { ...base, ...pre, me: third } }
	];

	let field = $state('');
	// Only this surface's field raises the keyboard, so other sections' fields on the all-sections page don't.
	let dockSurface: HTMLDivElement | undefined = $state();
</script>

<div class="states">
	<!-- The one bar that writes --dock-h. Focus the field on a phone and the bar hides (C-NOW-03). First, so its
	  hiding only moves what comes after it. -->
	<div class="surface dock" data-state-name="keyboard" bind:this={dockSurface}>
		<label>
			<span>{t.search.placeholder}</span>
			<input type="search" bind:value={field} />
		</label>
		<NowBar pill={{ ...base, me: third }} tab="discover" fieldsIn={dockSurface} party={base.party} />
	</div>
	{#each states as s (s.id)}
		<div class="surface" data-state-name={s.id}>
			<NowPill {...s.props} />
		</div>
	{/each}
	<div class="surface" data-state-name="bar-singing">
		<NowBar pill={{ ...base, now: song(me, 'Valerie'), me: singing }} tab="discover" dock={false} />
	</div>
</div>

<style>
	.states {
		display: grid;
		gap: var(--enc-space-lg);
		max-width: var(--enc-size-panel);
	}
	.surface {
		position: relative;
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-bg);
	}
	.dock {
		display: grid;
		gap: var(--enc-space-md);
		padding-top: var(--enc-space-base);
	}
	label {
		display: grid;
		gap: var(--enc-space-2xs);
		padding-inline: var(--enc-space-base);
		font-size: var(--enc-font-size-phone-small);
	}
	input {
		min-width: 0;
		min-height: var(--enc-size-tap);
		padding-inline: var(--enc-space-md);
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		border-radius: var(--enc-radius-pill);
		background: var(--enc-color-surface-sunken);
		color: var(--enc-color-text-primary);
		font: inherit;
	}
</style>
