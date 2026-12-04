<!-- C1f RoomRow (02 C1f, H-05 §4): the drawer's quiet "Room ›" row. A warn dot when setup needs a fix, a HOST tag when
  you're the host, both also said in its name. A button, not a link: it opens the Room sheet over the drawer. -->
<script lang="ts">
	import Tag from '$lib/components/enc/tag/Tag.svelte';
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
		t.drawer.roomRow + (isHost ? t.drawer.roomHostVh : '') + (warnCount > 0 ? t.drawer.roomFixVh(warnCount) : '')
	);
</script>

<!-- Named by its content, not aria-label: the visible "Room" and HOST are hidden, and one hidden span says it all. -->
<button type="button" class="room" aria-haspopup="dialog" onclick={onopen} data-room-row>
	<span class="vh">{name}</span>
	<span class="label" aria-hidden="true">{t.drawer.roomRow}</span>
	{#if isHost}<span aria-hidden="true"><Tag variant="host" label={t.room.hostTag} /></span>{/if}
	{#if warnCount > 0}<span class="dot" aria-hidden="true" data-warn-dot></span>{/if}
	<span class="chev" aria-hidden="true"></span>
</button>

<style>
	.room {
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		width: 100%;
		min-height: var(--enc-size-tap);
		padding: 0 var(--enc-space-sm);
		border: 0;
		border-radius: var(--enc-radius-row);
		background: transparent;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-label);
		font-weight: 600;
		text-align: start;
	}
	.label {
		color: var(--enc-color-text-primary);
	}
	.dot {
		width: var(--enc-space-xs);
		height: var(--enc-space-xs);
		border-radius: var(--enc-radius-pill);
		background: var(--enc-color-status-warn-fg);
	}
	/* The › is drawn, not written, so it is never read out or translated. */
	.chev {
		margin-left: auto;
		width: var(--enc-space-xs);
		height: var(--enc-space-xs);
		border-top: var(--enc-border-tube) solid currentColor;
		border-right: var(--enc-border-tube) solid currentColor;
		transform: rotate(45deg);
	}
</style>
