<!-- C2 SongArt (02 C2): the grooved record art with the song's lit sign-colour edge, pixel for pixel the prototype's
  `.art` (app.css). Decoration only, so it is hidden from assistive tech; the title beside it names the song. -->
<script lang="ts" module>
	import type { SongView } from '$lib/party/types';

	/** party.js `A`: the four sign colours a song's art can wear. */
	export const SIGN_COLOUR: Record<SongView['signColour'], string> = {
		pink: 'var(--enc-color-accent-primary)',
		cyan: 'var(--enc-color-accent-add)',
		orange: 'var(--enc-color-accent-cheer)',
		lilac: 'var(--enc-color-accent-late)'
	};
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		/** null is the blank art of a missing or gone song (G-12, G-13). Only `signColour` is read. */
		song: Pick<SongView, 'id' | 'signColour'> | null;
		size?: 'row' | 'tile';
		/** false drops the sign-colour edge, as blank art does. */
		lit?: boolean;
		/** A mark centred on the record (the duet icon on a card). */
		children?: Snippet;
	}
	let { song, size = 'row', lit = true, children }: Props = $props();

	const edge = $derived(song && lit ? SIGN_COLOUR[song.signColour] : undefined);
</script>

<span class="art" data-size={size} style:--c={edge} aria-hidden="true">{@render children?.()}</span>

<style>
	.art {
		display: block;
		border-radius: var(--enc-radius-row);
		background:
			radial-gradient(circle at 50% 50%, var(--enc-color-surface-base) 0 18%, transparent 19%),
			repeating-radial-gradient(
				circle at 50% 50%,
				var(--enc-color-room-groove-1) 0 var(--enc-space-3xs),
				var(--enc-color-room-groove-2) var(--enc-space-3xs) var(--enc-space-2xs)
			);
		border: var(--enc-border-line) solid var(--c, var(--enc-color-border-strong));
		--enc-glow-color: var(--c, transparent);
		box-shadow: inset var(--enc-glow-sm);
		flex: none;
		position: relative;
	}
	.art :global(svg) {
		position: absolute;
		inset: 0;
		margin: auto;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-text-primary);
	}
	.art[data-size='tile'] {
		width: 100%;
		aspect-ratio: 1;
	}
	.art[data-size='row'] {
		width: var(--enc-size-art-row);
		height: var(--enc-size-art-row);
		border-radius: var(--enc-radius-sm);
	}
</style>
