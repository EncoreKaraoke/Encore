<!-- ENC-NGTV-004: Singing in the next-gen header (tv.md §1: singing, singing-ondeck, singing-duet, singing-duet-key),
  each in the safe frame at 960 × 540. LyricStage with `band`: the header, then the lyric box alone. Gallery only until
  R-TV's switch. -->
<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'NG-TV-singing', title: 'Next-gen TV singing', surfaces: ['tv'] };
</script>

<script lang="ts">
	import type { Slot } from '$lib/party/tv-view';
	import type { NowView, PersonView, SongView } from '$lib/party/types';
	import TvHeader from '../header/TvHeader.svelte';
	import { headerOf, type Moment } from '../header/header';
	import LyricStage from '../stage/LyricStage.svelte';
	import type { BuiltLine } from '../stage/types';
	import { tvClock } from '../rotation-clock';

	const person = (id: string, firstName: string, slot: Slot): PersonView => ({
		id,
		name: firstName,
		firstName,
		slot,
		here: true,
		away: false,
		isHost: false,
		joinedAt: '2026-12-22T20:00:00Z',
		sungTonight: 1
	});
	const maya = person('p-maya', 'Maya', 1);
	const priya = person('p-priya', 'Priya', 3);
	const bo = person('p-bo', 'Bo', 7);
	const kai = person('p-kai', 'Kai', 8);

	const song = (id: string, title: string, artist: string): SongView => ({
		id,
		title,
		artist,
		durationSec: 240,
		state: 'ready',
		duet: false,
		signColour: 'pink',
		tags: []
	});
	const words = song('s-1', 'Sing It Loud', 'The Late Show');
	const shallow = { ...song('s-2', 'Shallow', 'Lady Gaga & Bradley Cooper'), duet: true };
	const zombie = { title: 'Zombie', artist: 'The Cranberries' };

	const now = (over: Partial<NowView> = {}): NowView => ({
		turnId: 't-1',
		singer: maya,
		partner: null,
		song: words,
		state: 'playing',
		startedAt: '2026-12-22T21:00:00Z',
		positionSec: 96,
		positionAt: '2026-12-22T21:01:36Z',
		durationSec: 240,
		keyShift: 0,
		guideLevel: null,
		lyricsUrl: '/lyrics/s-1',
		canKey: true,
		beat: { bpm: 120, onsetsMs: [], energy: [] },
		...over
	});
	const line = (id: string, part: BuiltLine['part'], row: string): BuiltLine => ({ id, rows: [row], part });
	const solo = [
		line('l1', null, 'Rain on the window, the bus is running late'),
		line('l2', null, 'Sing it loud, the whole room knows the words'),
		line('l3', null, 'One more chorus and the night is ours'),
		line('l4', null, 'Turn it up, the neighbours want this too')
	];
	const duet = [
		line('d1', 'a', "Hold the light, I'm coming down the stairs"),
		line('d2', 'b', 'Keep it steady, I can hear you there'),
		line('d3', 'a', "Somewhere past the water there's a song")
	];
	// The #6067 review's tall first row: a line that takes two rows.
	const tall: BuiltLine[] = [
		{
			id: 't1',
			part: 'a',
			rows: ["Hold the light, I'm coming down the stairs", 'and every step I take is closer to the sound']
		},
		...duet.slice(1)
	];
	const duo = now({ turnId: 't-2', singer: bo, partner: kai, song: shallow });
	const singing = (n: NowView): Moment => ({
		kind: 'singing',
		who: n.singer,
		partner: n.partner ?? undefined,
		song: n.song
	});

	const variants: {
		id: string;
		now: NowView;
		lines: BuiltLine[];
		current: number;
		moment: Moment;
		progress: number;
		keyMs?: number;
	}[] = [
		{ id: 'singing', now: now(), lines: solo, current: 1, moment: singing(now()), progress: 0.4 },
		{
			id: 'ondeck',
			now: now(),
			lines: solo,
			current: 1,
			moment: { kind: 'get-ready', who: priya, song: zombie },
			progress: 0.93
		},
		{ id: 'duet', now: duo, lines: duet, current: 0, moment: singing(duo), progress: 0.05 },
		// The key held up for the shot; `duet-key-3s` is the live ~3 s (AT-TV-12).
		{ id: 'duet-key', now: duo, lines: duet, current: 0, moment: singing(duo), progress: 0.05, keyMs: Infinity },
		{ id: 'duet-key-3s', now: duo, lines: duet, current: 0, moment: singing(duo), progress: 0.05, keyMs: 3000 },
		{ id: 'duet-key-tall', now: duo, lines: tall, current: 0, moment: singing(duo), progress: 0.05, keyMs: Infinity }
	];
	const room = { code: 'PINE42', qrPath: '', qrSize: 21 };

	// `duet-key-3s` gets a delta every second, as the live TV does (a pause, a break, a join): a fresh `now` for the
	// same turn, which must not bring the key back.
	let live = $state(duo);
	let deltas = $state(0);
	$effect(() => {
		let stop = () => {};
		const tick = () => {
			live = { ...live, positionSec: live.positionSec + 1 };
			deltas++;
			stop = tvClock.hold(1000, tick);
		};
		stop = tvClock.hold(1000, tick);
		return () => stop();
	});
</script>

<div class="list">
	{#each variants as v (v.id)}
		{@const fresh = v.id === 'duet-key-3s'}
		<div class="screen" data-part={v.id} data-deltas={fresh ? deltas : undefined}>
			<LyricStage
				now={fresh ? live : v.now}
				lines={v.lines}
				current={v.current}
				sung={0.45}
				phase="peak"
				room={room}
				duetKeyMs={v.keyMs ?? 0}
			>
				{#snippet band()}
					<TvHeader header={headerOf(v.moment, null)} code={room.code} here={14} progress={v.progress} />
				{/snippet}
			</LyricStage>
		</div>
	{/each}
</div>

<style>
	.list {
		display: grid;
		gap: var(--enc-space-lg);
	}
	/* The safe frame at 960 × 540. */
	.screen {
		inline-size: calc(60rem - 2 * var(--enc-size-tv-safe-x));
		block-size: calc(33.75rem - 2 * var(--enc-size-tv-safe-y));
	}
</style>
