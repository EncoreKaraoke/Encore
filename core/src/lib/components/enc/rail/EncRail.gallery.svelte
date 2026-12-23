<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'NGF-006', title: 'Rail, hero and switch', surfaces: ['app'] };
</script>

<script lang="ts">
	// ENC-NGF-006's three parts: a rail of corner-＋ tiles (one added, one yours, one in the making), the hero bare and
	// tinted by a singer slot, and the switch off, on and disabled. Song names and the hero's name are sample data.
	import { t } from '$lib/copy';
	import type { SongView } from '$lib/party/types';
	import { SvelteSet } from 'svelte/reactivity';
	import SongCard from '../song-card/SongCard.svelte';
	import EncHero from '../hero/EncHero.svelte';
	import EncSwitch from '../switch/EncSwitch.svelte';
	import EncRail from './EncRail.svelte';

	const COLOURS = ['pink', 'orange', 'cyan', 'lilac'] as const;
	const song = (id: string, title: string, artist: string, i: number): SongView => ({
		id,
		title,
		artist,
		durationSec: 210,
		state: 'ready',
		duet: false,
		signColour: COLOURS[i % 4]!,
		tags: []
	});
	const songs: SongView[] = [
		song('r1', 'Valerie', 'Amy Winehouse', 0),
		song('r2', 'Mr. Brightside', 'The Killers', 1),
		song('r3', 'Dancing Queen', 'ABBA', 2),
		{
			...song('r4', 'Total Eclipse of the Heart', 'Bonnie Tyler', 3),
			state: 'prep',
			tags: [{ label: t.song.tag.prep(7), variant: 'warn', icon: 'clock' }]
		},
		song('r5', 'Livin’ on a Prayer', 'Bon Jovi', 4),
		song('r6', 'I Will Survive', 'Gloria Gaynor', 5)
	];
	const added = new SvelteSet<string>(['r2']);
	const NAME = 'Maya';
	let buzz = $state(false);
	let keep = $state(true);
</script>

{#snippet tile(s: SongView)}
	<SongCard
		song={s}
		layout="tile"
		corner
		added={added.has(s.id)}
		mine={s.id === 'r3'}
		onopen={() => {}}
		onadd={() => void added.add(s.id)}
	/>
{/snippet}

<div data-state="rail"><EncRail items={songs} key={(s) => s.id} tile={tile} label={t.shelf['room-loves'].title} /></div>
<div data-state="hero"><EncHero><h2>{NAME}</h2></EncHero></div>
<div data-state="hero-tint"><EncHero tint={2}><h2>{NAME}</h2></EncHero></div>
<div data-state="switch" class="row">
	<span id="ngf-buzz">{t.you.phone.buzzLabel}</span>
	<EncSwitch checked={buzz} aria-labelledby="ngf-buzz" onchange={(v) => (buzz = v)} />
</div>
<div data-state="switch-on" class="row">
	<span id="ngf-keep">{t.you.nights.keepLabel}</span>
	<EncSwitch checked={keep} aria-labelledby="ngf-keep" onchange={(v) => (keep = v)} />
</div>
<div data-state="switch-disabled" class="row">
	<span id="ngf-cant">{t.you.phone.buzzCant}</span>
	<EncSwitch checked={false} aria-labelledby="ngf-cant" disabled onchange={() => {}} />
</div>

<style>
	/* A tab's column pads by space.base, which the rail and the hero bleed into; the frame pads by space.md. */
	[data-state] {
		margin-bottom: var(--enc-space-lg);
		padding-inline: calc(var(--enc-space-base) - var(--enc-space-md));
	}
	.row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--enc-space-md);
		min-height: var(--enc-size-tap);
	}
	h2 {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-title);
	}
</style>
