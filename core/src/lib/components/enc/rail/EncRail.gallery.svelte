<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'NG-F-rail', title: 'Next-gen rail, hero and switch', surfaces: ['app'] };
</script>

<script lang="ts">
	// ENC-NGF-006 (shell.md §2): the hero with the room's pink glow and in a singer's colour, a rail of song tiles with
	// the corner ＋, and the switch. Gallery only until the tabs that use them land. Song names are sample data.
	import { t } from '$lib/copy';
	import type { SongView } from '$lib/party/types';
	import { SvelteSet } from 'svelte/reactivity';
	import EncHero from '../hero/EncHero.svelte';
	import SongCard from '../song-card/SongCard.svelte';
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
	const songs = [
		song('s1', 'Dancing Queen', 'ABBA', 0),
		song('s2', 'Purple Rain', 'Prince', 1),
		song('s3', 'Valerie', 'Amy Winehouse', 2),
		song('s4', 'Africa', 'Toto', 3),
		song('s5', 'Zombie', 'The Cranberries', 4),
		song('s6', 'Jolene', 'Dolly Parton', 5)
	];
	const added = new SvelteSet<string>();
	let buzz = $state(true);
	let calm = $state(false);
</script>

{#snippet tile(s: SongView)}
	<SongCard song={s} layout="tile" added={added.has(s.id)} onopen={() => {}} onadd={() => void added.add(s.id)} />
{/snippet}

<!-- Each part is a phone's width: the frame's padding is taken back, and the page's own is space.base. -->
<div class="screen" data-part="hero">
	<EncHero><h1>{t.surprise.label}</h1></EncHero>
</div>
<div class="screen" data-part="hero-tint">
	<EncHero tint={2}><h1>{t.surprise.label}</h1></EncHero>
</div>
<div class="screen" data-part="rail">
	<EncRail items={songs} key={(s) => s.id} tile={tile} label={t.surprise.label} />
</div>
<div class="screen" data-part="switch" data-buzz={buzz} data-calm={calm}>
	<div class="row">
		<span>{t.you.phone.buzzLabel}</span>
		<EncSwitch bind:checked={buzz} label={t.you.phone.buzzLabel} />
	</div>
	<div class="row">
		<span>{t.you.phone.rmLabel}</span>
		<EncSwitch bind:checked={calm} label={t.you.phone.rmLabel} />
	</div>
	<div class="row">
		<span>{t.you.phone.bigLyrLabel}</span>
		<EncSwitch checked={false} disabled label={t.you.phone.bigLyrLabel} />
	</div>
</div>

<style>
	.screen {
		margin: 0 calc(-1 * var(--enc-space-md)) var(--enc-space-lg);
		padding-inline: var(--enc-space-base);
		overflow-x: clip;
	}
	h1 {
		margin: var(--enc-space-2xl) 0 0;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-heading);
		line-height: var(--enc-font-line-height-tight);
	}
	.row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
	}
</style>
