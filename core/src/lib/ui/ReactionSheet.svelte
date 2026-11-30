<!-- Its CSS rides in its lazy chunk: SvelteKit links a lazy component's stylesheet on every route of the layout
	that imports it, so a separate file cost each phone route ~0.55 KB up front (#1505). -->
<svelte:options css="injected" />

<script lang="ts">
	/* THE MORE SHEET (#1467): every reaction in one grid, opened from the Cheer tray's More key. A native modal
	   <dialog>, so focus is held inside it, Esc closes it and focus goes back to More. A tap sends and the sheet stays,
	   so a fan can cheer again; ✕, Esc or a tap on the dim backdrop closes it. Loaded on first open, so the dock's
	   own chunk carries only the key. */
	import { REACTIONS, type ReactionKind } from '$lib/contract';
	import Icon from '$lib/ui/Icon.svelte';
	import ReactionGlyph from '$lib/ui/ReactionGlyph.svelte';

	let {
		singerName,
		onreact,
		onclose
	}: { singerName: string | null; onreact: (kind: ReactionKind) => void; onclose: () => void } = $props();

	let dialog = $state<HTMLDialogElement | undefined>();
	$effect(() => {
		dialog?.showModal();
		return () => dialog?.close();
	});

	function send(kind: ReactionKind) {
		if (navigator.vibrate) navigator.vibrate(8);
		onreact(kind);
	}
</script>

<dialog
	class="sheet"
	aria-label="Cheer for {singerName ?? 'the singer'}"
	bind:this={dialog}
	oncancel={(e) => (e.preventDefault(), onclose())}
	onclick={(e) => e.target === dialog && onclose()}
>
	<div class="top">
		<button class="close" onclick={onclose} aria-label="Close"><Icon name="close" /></button>
	</div>
	<div class="grid">
		{#each REACTIONS as r (r.id)}
			<button class="cheer" onclick={() => send(r.id)} aria-label={r.label}>
				<span class="pic"><ReactionGlyph kind={r.id} /></span>
			</button>
		{/each}
	</div>
</dialog>

<style>
	/* A bottom sheet: the browser's modal dialog, pinned to the bottom edge, full width up to the prose measure. */
	.sheet {
		position: fixed;
		inset: auto 0 0;
		width: 100%;
		max-width: var(--measure-prose);
		margin: 0 auto;
		box-sizing: border-box;
		padding: var(--space-md) var(--space-2xl) calc(var(--space-2xl) + env(safe-area-inset-bottom, 0px));
		border: 0;
		border-radius: var(--radius-lg) var(--radius-lg) 0 0;
		background: var(--card);
		color: var(--ink);
	}
	.sheet::backdrop {
		background: var(--scrim-strong);
	}

	.top {
		display: flex;
		justify-content: flex-end;
		margin-bottom: var(--space-sm);
	}

	.grid {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: var(--space-md);
	}

	.cheer,
	.close {
		display: grid;
		place-items: center;
		padding: 0;
		border: 0;
		background: var(--card2);
		color: var(--ink);
	}
	.cheer {
		aspect-ratio: 1;
		min-height: var(--tap);
		border-radius: var(--radius-md);
	}
	.close {
		width: var(--tap);
		height: var(--tap);
		border-radius: var(--radius-pill);
	}

	.pic {
		width: 50%;
		height: 50%;
	}

	@media (prefers-reduced-motion: no-preference) {
		.sheet[open] {
			animation: sheet-up var(--motion-base) ease-out;
		}
		.cheer {
			transition: transform var(--motion-fast) ease-out;
		}
		.cheer:active {
			transform: scale(0.9);
		}
	}
	@keyframes sheet-up {
		from {
			opacity: 0;
			transform: translateY(16px);
		}
	}
</style>
