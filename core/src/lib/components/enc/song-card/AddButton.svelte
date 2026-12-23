<!-- C2 Add (02 C2): the 48px cyan + on a song card, pixel for pixel the prototype's `.add` (app.css). A plain
  button rather than ui/button: every one of its defaults would be replaced. Labels per C-SONG-01. -->
<script lang="ts">
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import type { SongView } from '$lib/party/types';
	import { kitWords } from '../kit-words';
	import { roomStatus } from '../room-status';

	interface Props {
		song: Pick<SongView, 'id' | 'title' | 'artist' | 'state' | 'makeMin'>;
		/** Just added: the ✓, held for motion.done by the caller. */
		added?: boolean;
		/** Already in your songs: the same ✓ with the ok outline; a tap adds nothing. */
		mine?: boolean;
		onadd: () => Promise<void> | void;
		/** A tap on the `mine` pill: the caller toasts "Already in your songs" (C9). */
		onmine?: () => void;
		/** NG-046: the 28px corner ＋ on a next-gen rail tile, with a 44px hit area. */
		corner?: boolean;
	}
	let { song, added = false, mine = false, onadd, onmine, corner = false }: Props = $props();

	const a = kitWords().addButton;
	const room = roomStatus();
	const kind = $derived(
		added ? 'done' : mine ? 'mine' : song.state === 'cant' ? 'cant' : song.state === 'prep' ? 'prep' : 'add'
	);
	const label = $derived(
		kind === 'done'
			? a.doneLabel(song.title, song.artist)
			: kind === 'mine'
				? // "Added, Valerie, Amy Winehouse is in your songs", as the just-added ✓ reads.
					`${a.done}, ${a.mineLabel(song.title, song.artist)}`
				: kind === 'cant'
					? a.cantLabel(song.title, song.artist)
					: a.label(song.title, song.artist) + (kind === 'prep' ? a.prepSuffix(song.makeMin) : '')
	);
	let busy = $state(false);
	// The prototype's `.add.mine` is a "✓ Added" pill, for a song that was yours once the room's snapshot had landed and
	// the card was drawn. One that becomes yours on screen after that (its ✓, the song sheet, another phone) keeps the
	// circle, so nothing grows (#3215).
	let pillOk = $state(true);
	let settled = false;
	$effect(() => {
		const yours = mine && !added;
		if (!room.joined) return;
		if (!settled) [settled, pillOk] = [true, yours];
		else if (!yours) pillOk = false;
	});
	// A corner ＋ stays a circle: a pill would cover the tile's art.
	const pill = $derived(kind === 'mine' && pillOk && !corner);

	async function tap() {
		if (kind === 'mine') return onmine?.();
		if (kind === 'done' || busy) return;
		busy = true;
		try {
			await onadd();
		} finally {
			busy = false;
		}
	}
</script>

<button
	type="button"
	class="add"
	data-kind={kind}
	data-pill={pill || undefined}
	data-corner={corner || undefined}
	aria-label={label}
	aria-busy={busy || undefined}
	disabled={kind === 'cant'}
	onclick={tap}
>
	{#if kind === 'done' || kind === 'mine'}<Check />{#if pill}<span class="word">{a.done}</span>{/if}{:else}<Plus />{/if}
</button>

<style>
	.add {
		appearance: none;
		width: var(--enc-size-tap);
		height: var(--enc-size-tap);
		border-radius: 50%;
		border: 0;
		background: var(--enc-color-accent-add);
		color: var(--enc-color-text-on-neon);
		display: grid;
		place-items: center;
		cursor: pointer;
		flex: none;
		padding: 0;
		--enc-glow-color: var(--enc-color-accent-add);
		box-shadow: var(--enc-glow-press);
		transition: transform var(--enc-motion-duration-tap) var(--enc-motion-easing-out);
	}
	.add :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	.add:active {
		transform: scale(0.9);
	}
	.add[data-kind='prep'] {
		background: var(--enc-color-bg);
		color: var(--enc-color-accent-add);
		border: var(--enc-border-tube) solid var(--enc-color-accent-add);
		box-shadow: none;
	}
	.add:disabled {
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-dim);
		border: var(--enc-border-tube) dashed var(--enc-color-border-strong);
		cursor: not-allowed;
		box-shadow: none;
	}
	/* The just-added ✓ keeps the +'s 48 px circle, so an Add moves nothing (#3215); "Added" is in its name only. */
	.add[data-kind='done'],
	.add[data-kind='mine'] {
		background: var(--enc-color-status-ok-fg);
		box-shadow: none;
	}
	.add[data-kind='mine'] {
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-primary);
		border: var(--enc-border-line) solid var(--enc-color-status-ok-fg);
	}
	.add[data-kind='mine'] :global(svg) {
		color: var(--enc-color-status-ok-fg);
	}
	/* NG-046: the button is size.tap-min, its hit area, and draws its 28px circle inside, which has no token of its
	   own: the icon plus a tube each side. Each state's fill moves onto the circle. */
	.add[data-corner] {
		--corner: calc(var(--enc-size-icon) + var(--enc-border-tube) * 2);
		--corner-inset: calc((var(--enc-size-tap-min) - var(--corner)) / 2);
		width: var(--enc-size-tap-min);
		height: var(--enc-size-tap-min);
		background: none;
		border: 0;
		box-shadow: none;
		isolation: isolate;
	}
	.add[data-corner]::before {
		content: '';
		position: absolute;
		z-index: -1;
		inset: var(--corner-inset);
		box-sizing: border-box;
		border-radius: 50%;
		background: var(--enc-color-accent-add);
		box-shadow: var(--enc-glow-sm);
	}
	.add[data-corner][data-kind='prep']::before {
		background: var(--enc-color-bg);
		border: var(--enc-border-tube) solid var(--enc-color-accent-add);
		box-shadow: none;
	}
	.add[data-corner][data-kind='done']::before {
		background: var(--enc-color-status-ok-fg);
		box-shadow: none;
	}
	.add[data-corner][data-kind='mine']::before {
		background: var(--enc-color-surface-raised);
		border: var(--enc-border-line) solid var(--enc-color-status-ok-fg);
		box-shadow: none;
	}
	.add[data-corner]:disabled::before {
		background: var(--enc-color-surface-base);
		border: var(--enc-border-tube) dashed var(--enc-color-border-strong);
		box-shadow: none;
	}
	.add[data-corner] :global(svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
		stroke-width: var(--enc-border-tube-pressed);
	}
	.add[data-pill] {
		width: auto;
		border-radius: var(--enc-radius-pill);
		padding: 0 var(--enc-space-md) 0 var(--enc-space-sm);
		gap: var(--enc-space-3xs);
		display: inline-flex;
		align-items: center;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-phone-small);
	}
</style>
