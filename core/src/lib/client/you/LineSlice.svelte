<!-- ENC-NGYOU-001 Tonight's slice (you.md §2 and §4, NG-048, AT-YOU-01/03): a block per song from Now to your last,
  a gap between rounds; yours lit, labelled, and pushing Your song; stepped out, outlined. Long, it scrolls sideways
  from Now with a right-edge fade while there is more, and its blocks keep their size. The other blocks are hidden
  from screen readers, read once as the summary line. -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { BLOCK_PX, type Block } from './slice';

	/** `blockPx`: a block plus its gap as drawn (1/13 of the column), for the labels' layout (`sliceOf`). */
	let { groups, blockPx = $bindable(BLOCK_PX) }: { groups: Block[][]; blockPx?: number } = $props();

	const tn = t.you.tonight;
	const two = $derived(groups.some((g) => g.some((b) => b.lo)));
	const count = $derived(groups.reduce((n, g) => n + g.filter((b) => !b.held).length, 0));

	// The fade only while more is off the right edge.
	let el = $state<HTMLElement | null>(null);
	let more = $state(false);
	const measure = () => {
		if (!el) return;
		more = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
		const pl = el.querySelector<HTMLElement>('.pl');
		const gap = pl?.parentElement ? parseFloat(getComputedStyle(pl.parentElement).columnGap) || 0 : 0;
		const pitch = pl ? Math.round((pl.getBoundingClientRect().width + gap) * 10) / 10 : 0;
		if (pitch > 0 && pitch !== blockPx) blockPx = pitch;
	};
	$effect(() => {
		void groups;
		const box = el;
		if (!box) return;
		measure();
		const ro = new ResizeObserver(measure);
		ro.observe(box);
		return () => ro.disconnect();
	});
</script>

<div class="wrap">
	<p class="vh">{tn.summary(count)}</p>
	<div class="slice" class:two={two} class:over={more} data-region="slice" bind:this={el} onscroll={measure}>
		{#each groups as group, gi (gi)}
			<div class="grp" data-round={gi}>
				{#each group as b (b.id)}
					{#if b.yours}
						<span
							class="pl me"
							class:held={b.held}
							class:lo={b.lo}
							class:start={b.start}
							class:end={b.end}
							data-turn={b.id}
							><a
								href={resolve('/(client)/you/song/[turnId]', { turnId: b.id })}
								aria-label={b.place ? tn.block(b.title, b.place) : `${b.title}, ${t.line.out}`}
								data-turn={b.id}
							></a>{#if !b.bare}<span class="lb" aria-hidden="true">{b.title}</span>{/if}</span
						>
					{:else}
						<span class="pl" aria-hidden="true"></span>
					{/if}
				{/each}
			</div>
		{/each}
	</div>
</div>

<style>
	/* The column's width is the blocks' measure: 13 across a phone, as the prototype's `100vw` reads there. */
	.wrap {
		container-type: inline-size;
		min-width: 0;
	}
	.vh {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	/* Out to the screen's right edge through the page's padding (wf.css `.slice`); the labels sit under the blocks. */
	.slice {
		display: flex;
		gap: var(--enc-space-sm);
		overflow-x: auto;
		scrollbar-width: none;
		/* Room under the blocks for their labels and the tap targets that reach down over them. */
		margin-right: calc(-1 * var(--enc-space-base));
		padding: var(--enc-space-3xs) var(--enc-space-base) calc(var(--enc-size-tap-min) - var(--enc-space-base)) 0;
	}
	.slice::-webkit-scrollbar {
		display: none;
	}
	.slice.two {
		padding-bottom: calc(var(--enc-space-xl) * 2);
	}
	.slice.over {
		mask-image: linear-gradient(to left, transparent, var(--enc-color-bg) var(--enc-space-3xl));
	}
	.grp {
		display: flex;
		gap: var(--enc-space-3xs);
		flex: none;
	}
	.pl {
		position: relative;
		flex: none;
		box-sizing: border-box;
		width: calc((100cqi - 2 * var(--enc-space-sm) - 12 * var(--enc-space-3xs)) / 13);
		height: var(--enc-space-base);
		border-radius: var(--enc-radius-xs);
		background: var(--enc-color-surface-raised);
	}
	/* Yours is lit in a layer of its own, so its label below reads on the page, not on the block. */
	.pl.me {
		background: none;
	}
	.pl.me::before {
		--enc-glow-color: var(--enc-color-accent-primary);
		content: '';
		position: absolute;
		inset: 0;
		border-radius: inherit;
		background: var(--enc-color-accent-primary);
		box-shadow: var(--enc-glow-sm);
	}
	.pl.held::before {
		background: none;
		border: var(--enc-border-line) dashed var(--enc-color-accent-primary);
		box-shadow: none;
	}
	/* The door: a tap target from the block's top down over its label (wf.css `.pl.me::after`), across its
	   neighbours. */
	.pl a {
		position: absolute;
		z-index: 1;
		left: 50%;
		top: calc(-1 * var(--enc-space-3xs));
		width: max(100%, var(--enc-size-tap-min));
		height: var(--enc-size-tap-min);
		transform: translateX(-50%);
		border-radius: var(--enc-radius-sm);
	}
	.lb {
		position: absolute;
		top: calc(100% + var(--enc-space-2xs));
		left: 50%;
		transform: translateX(-50%);
		white-space: nowrap;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-primary);
	}
	.lo .lb {
		top: calc(100% + var(--enc-space-xl));
	}
	.start .lb {
		left: 0;
		transform: none;
	}
	.end .lb {
		left: auto;
		right: 0;
		transform: none;
	}
</style>
