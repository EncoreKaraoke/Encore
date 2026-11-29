<!-- THE TAB BEFORE THE PHONE KNOWS IT IS IN THE ROOM: grey rows where the tab's list will be, and no join form,
	because only a 401 from /api/me proves a guest is out (`RoomLink.status`). After UNREACHABLE_AFTER_MS of asking it
	says so above the rows — still asking, and the tab fills in by itself when the party answers. -->
<script lang="ts">
	import SkeletonRows from '$lib/ui/SkeletonRows.svelte';
	import Icon from '$lib/ui/Icon.svelte';

	let { unreachable }: { unreachable: boolean } = $props();
</script>

{#snippet words(shown: boolean)}
	<p class="title">
		{#if shown}Can't reach the party. Trying again…{/if}
	</p>
	<p class="hint">
		{#if shown}<Icon name="wifi" /> Check you're on the party Wi-Fi.{/if}
	</p>
{/snippet}

<div class="pending" data-room-pending>
	<!-- The live region is MOUNTED EMPTY, and only its text arrives: a screen reader often stays silent for one inserted
		with its words already in it. A hidden copy of the same words shares its grid cell, so the box is the words'
		height at any width and text size, and the rows below never step down (#1481). The hint is the one thing a guest
		can do, so it stays words, beside the Wi-Fi mark (UI checklist T2). -->
	<div class="msg">
		<div class="ghost" aria-hidden="true">{@render words(true)}</div>
		<div role="status">{@render words(unreachable)}</div>
	</div>
	<SkeletonRows count={4} label="Checking you're in the room…" />
</div>

<style>
	.pending {
		display: flex;
		flex-direction: column;
		gap: var(--space-md);
		/* No padding of its own: each tab renders it inside its own `main`, so the rows sit where the tab's rows will. */
	}
	.msg {
		display: grid;
	}
	.msg > * {
		grid-area: 1 / 1;
	}
	.ghost {
		visibility: hidden;
	}
	.title,
	.hint {
		display: flex;
		align-items: center;
		gap: var(--space-xs);
		margin: 0;
	}
	.title {
		color: var(--warn);
		font-size: var(--ph-text-base);
		font-weight: 600;
	}
	.hint {
		color: var(--ink-dim);
		font-size: var(--ph-text-sm);
	}
</style>
