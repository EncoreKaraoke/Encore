<!-- C1f RoomRow (02 C1f, H-05 §4): the drawer's quiet "Room ›" row. A warn dot when setup needs a fix, a HOST tag when
  you're the host, both also said in its name. A button, not a link: it opens the Room sheet over the drawer. -->
<script lang="ts">
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Settings from '$lib/components/enc/icons/Settings.svelte';
	import { t } from '$lib/copy';

	interface Props {
		isHost: boolean;
		/** Setup checks to fix on this phone (D-13); 0 hides the dot. */
		warnCount: number;
		onopen: () => void;
	}
	let { isHost, warnCount, onopen }: Props = $props();

	// One name, the visible "Room" first (label in name): "Room: you're the host: 2 setup checks to fix".
	const name = $derived(
		t.room.sheet.title + (isHost ? t.drawer.roomHostVh : '') + (warnCount > 0 ? t.drawer.roomFixVh(warnCount) : '')
	);
</script>

<!-- Named by its content, not aria-label: the visible "Room" and HOST are hidden, and one hidden span says it all. -->
<button type="button" class="room" aria-haspopup="dialog" onclick={onopen} data-room-row>
	<span class="vh">{name}</span>
	<Settings aria-hidden="true" />
	<span class="label" aria-hidden="true">{t.room.sheet.title}</span>
	{#if isHost}<span class="hl" aria-hidden="true">{t.host.badge}</span>{/if}
	{#if warnCount > 0}<span class="dot" aria-hidden="true" data-warn-dot></span>{/if}
	<Back class="chev" aria-hidden="true" />
</button>

<style>
	/* As the prototype's `.roomrow`: the settings icon, a hairline above, in the secondary ink until hovered. */
	.room {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		width: 100%;
		min-height: var(--enc-size-tap);
		padding: 0 var(--enc-space-2xs);
		border: 0;
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		background: transparent;
		color: var(--enc-color-text-secondary);
		font-weight: var(--enc-font-weight-semibold);
		text-align: start;
		cursor: pointer;
	}
	.room:hover,
	.room:focus-visible {
		color: var(--enc-color-text-primary);
	}
	.room > :global(svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	/* The host mark, filled as the prototype's `.roomrow .hl` (and SingerChip's), not the shelf caption's outline. */
	.hl {
		flex: none;
		line-height: var(--enc-font-line-height-chip);
		padding: 0 var(--enc-space-2xs);
		border-radius: var(--enc-radius-xs);
		background: var(--enc-color-accent-cheer);
		color: var(--enc-color-text-on-neon);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-min);
		font-weight: var(--enc-font-weight-black);
		letter-spacing: var(--enc-font-tracking-caps);
	}
	.dot {
		width: var(--enc-space-xs);
		height: var(--enc-space-xs);
		border-radius: var(--enc-radius-pill);
		background: var(--enc-color-status-warn-fg);
	}
	/* The › is an icon, not text, so it is never read out or translated: app.js's mirrored `#i-back`. */
	.room > :global(.chev) {
		margin-left: auto;
		transform: scaleX(-1);
	}
</style>
