<!-- ENC-NGTV-003 (next-gen tv.md §4 You're up, DL-BLD-331 hero A; T-03): the You're up splash, 8 s, with no header.
  The screen floods with the singer's colour and the type is ink (`text-on-neon`): "You're up", the ink disc with the
  initial in the singer's colour, the name at poster scale, Song · Artist and "Starts in N". One pool of light behind
  the mark and the name breathes on the beat; a light sweep crosses every 4 beats. Both lights are cells of the one
  glow atlas (TV-54: no gradient or blur at runtime), and every motion is transform or opacity. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { t } from '$lib/copy/en-tv';
	import { initialOf, slotColour } from '$lib/components/enc/singer/singer';
	import type { PersonView } from '$lib/party/types';

	let {
		who,
		partner,
		song,
		left,
		beatMs
	}: {
		who: PersonView;
		partner?: PersonView;
		song: { title: string; artist?: string };
		/** Whole seconds until the song starts: 8 down to 1; 0 shows no count. */
		left: number;
		/** The song's beat, from its bpm; the token's 120 bpm without one. */
		beatMs?: number;
	} = $props();

	const name = $derived(t.tv.t03.who(who.firstName, partner?.firstName));
	const marks = $derived(partner ? [who, partner] : [who]);
	// The first digit arrives with the flood; only a change crossfades, so the bloom runs no fourth layer.
	const first = untrack(() => left);
</script>

<div
	class="splash"
	data-tv-splash
	style:--s={slotColour(who.slot)}
	style:--beat={beatMs ? `${beatMs}ms` : undefined}
	style:--len={[...name].length}
>
	<div class="was" aria-hidden="true"></div>
	<div class="flood" aria-hidden="true"></div>
	<div class="pool" aria-hidden="true"></div>
	<div class="sweep" aria-hidden="true"></div>
	<div class="poster">
		<div class="kick">{t.tv.splash.kick}</div>
		<div class="who" data-box="name">
			{#each marks as p (p.id)}<span class="mark" aria-hidden="true" style:--s={slotColour(p.slot)}
					>{initialOf(p.firstName)}</span
				>{/each}<bdi class="sign">{name}</bdi>
		</div>
		<span class="sa" data-song-meta>
			<bdi class="ti">{song.title}</bdi>{#if song.artist}<span class="sep" aria-hidden="true"></span><bdi class="ar"
					>{song.artist}</bdi
				>{/if}
		</span>
		<!-- Past the count, or when the music is the count (T-03 §5 lead-in), no line says "Starts in 0". -->
		{#if left > 0}
			<div class="starts" data-starts={left}>
				{t.tv.splash.startsIn}
				{#key left}<b data-tick={left === first ? undefined : ''}>{left}</b>{/key}
			</div>
		{/if}
	</div>
</div>

<style>
	.splash {
		--beat: var(--enc-motion-beat-default);
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		overflow: hidden;
		background: var(--s);
		color: var(--enc-color-text-on-neon);
	}
	/* The flood: one disc of the singer's colour, wide enough to cover the screen from its centre, grows over the
	   screen that was there (`.was`, the TV's dark, shown only while it grows). The splash's own colour is the
	   ground under the type, so its contrast reads against the flood. */
	.was {
		position: absolute;
		inset: 0;
		background: var(--enc-color-surface-base);
		opacity: 0;
		pointer-events: none;
	}
	.flood,
	.pool {
		position: absolute;
		left: 50%;
		translate: -50% -50%;
		pointer-events: none;
	}
	.flood {
		top: 50%;
		inline-size: 150rem;
		aspect-ratio: 1;
		border-radius: 50%;
		background: var(--s);
	}
	/* A's pool: the light behind the mark and the name together (white 34% to 12% to clear, in the atlas). */
	.pool {
		top: 46%;
		inline-size: 96%;
		block-size: 74%;
		background: url('/tv/glow/atlas.webp') no-repeat var(--enc-tv-glow-splash-pool-pos) /
			var(--enc-tv-glow-splash-pool-size);
	}
	.sweep {
		position: absolute;
		inset-block: -20%;
		left: 0;
		inline-size: 30%;
		background: url('/tv/glow/atlas.webp') no-repeat var(--enc-tv-glow-splash-sweep-pos) /
			var(--enc-tv-glow-splash-sweep-size);
		transform: translateX(-120%) skewX(-12deg);
		pointer-events: none;
	}
	.poster {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--enc-space-sm);
		/* The flood runs past the safe frame; the type stays inside it, so a long title ellipsizes there. */
		max-inline-size: calc(100% - 2 * var(--enc-size-tv-safe-x));
		text-align: center;
	}
	.kick {
		font: var(--enc-font-weight-bold) var(--enc-font-size-tv960-heading) / var(--enc-font-line-height-tv-name)
			var(--enc-font-family-sign);
	}
	/* Name and mark fill about 3/4 of the width; a long name shrinks by its length (--len), capped at 15.5rem. */
	.who {
		display: flex;
		align-items: center;
		gap: 0.14em;
		margin-block: 0.19em;
		font-size: min(15.5rem, calc(50rem / (var(--len) * 0.62 + 0.64)));
		line-height: var(--enc-font-line-height-tight);
		white-space: nowrap;
	}
	.sign {
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
	}
	.mark {
		display: inline-grid;
		flex: none;
		place-items: center;
		inline-size: 1.85em;
		block-size: 1.85em;
		margin-block-start: 0.2em;
		border-radius: 50%;
		background: var(--enc-color-text-on-neon);
		color: var(--s);
		/* The initial at about a quarter of the name's size, in a disc 1.85 times its own; never under the TV's 20 px
		   floor, which a long duet's shrunk name would take it below. */
		font: var(--enc-font-weight-bold) max(0.27em, var(--enc-font-size-tv960-secondary)) /
			var(--enc-font-line-height-tight) var(--enc-font-family-sign);
	}
	.mark + .mark {
		margin-inline-start: -0.45em;
	}
	.sa {
		display: flex;
		justify-content: center;
		max-inline-size: 100%;
		min-inline-size: 0;
		font-size: var(--enc-font-size-tv960-heading);
		line-height: var(--enc-font-line-height-tv-name);
		white-space: nowrap;
	}
	.sa .ti {
		flex: none;
		max-inline-size: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.sa .ar {
		flex: 0 1 auto;
		min-inline-size: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	/* A drawn disc, not a glyph: the TV draws no sign outside ASCII (AR-37). */
	.sep {
		flex: none;
		align-self: center;
		inline-size: 0.2em;
		block-size: 0.2em;
		margin-inline: 0.4em;
		border-radius: 50%;
		background: currentColor;
	}
	.starts {
		font: var(--enc-font-weight-regular) var(--enc-font-size-tv960-name) / var(--enc-font-line-height-tv-name)
			var(--enc-font-family-body);
	}
	.starts b {
		display: inline-block;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-variant-numeric: tabular-nums;
	}
	/* Reduced motion (tv.md §4): no flood wipe, sweep or breathing; the light is simply there. */
	.sweep {
		display: none;
	}
	@media (prefers-reduced-motion: no-preference) {
		.was {
			animation: was var(--enc-motion-duration-bloom) linear;
		}
		.flood {
			animation: flood var(--enc-motion-duration-bloom) var(--enc-motion-easing-out);
		}
		.pool {
			animation: breathe var(--beat) var(--enc-motion-easing-beat) infinite alternate;
		}
		.sweep {
			display: block;
			animation: sweep calc(var(--beat) * 4) var(--enc-motion-easing-hum) infinite;
		}
		.starts b[data-tick] {
			animation: digit var(--enc-motion-duration-tap) var(--enc-motion-easing-out);
		}
	}
	@keyframes was {
		from,
		to {
			opacity: 1;
		}
	}
	@keyframes flood {
		from {
			transform: scale(0);
		}
	}
	@keyframes breathe {
		to {
			transform: scale(var(--enc-motion-beat-thump-scale));
			opacity: var(--enc-opacity-beat);
		}
	}
	@keyframes sweep {
		to {
			transform: translateX(440%) skewX(-12deg);
		}
	}
	@keyframes digit {
		from {
			opacity: 0;
		}
	}
</style>
