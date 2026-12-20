<!-- Lean §3.6b P1 Info popover: a label, an (i) after it, and the one sentence that teaches the term. Tap only on the
  phone: tap (i) again, tap outside, Esc or Back closes it. `hover` (admin desktop) also opens it on hover or focus,
  after a short delay. Never on the TV, and no actions inside. -->
<script lang="ts" module>
	/** Hover or focus to open on admin desktop, so a pointer passing over (i) does not flash it. */
	export const HOVER_OPEN_MS = 400;
</script>

<script lang="ts">
	import { onDestroy } from 'svelte';
	import Info from '$lib/components/enc/icons/Info.svelte';
	import { kitWords } from '../kit-words';
	import { holdBack } from '$lib/components/enc/sheet/back-hold';

	interface Props {
		label: string;
		text: string;
		/** Admin desktop: hover and keyboard focus open it too (a tooltip). */
		hover?: boolean;
		/** The label's id, for a control's aria-labelledby. */
		labelId?: string;
		/** The (i)'s own name when the spec gives one ("How checks work"); else "About {label}". */
		about?: string;
		/** Makes the label this heading, with the (i) after it rather than inside it, so the heading's name is the label. */
		heading?: 'h2' | 'h3';
		/** Only the (i), for a label its container draws (a sheet's title, #5374); `label` still names the (i). */
		bare?: boolean;
	}
	let { label, text, hover = false, labelId, about, heading, bare = false }: Props = $props();
	const kit = kitWords();

	const uid = $props.id();
	const popId = `${uid}-pop`;
	const labId = $derived(labelId ?? `${uid}-lab`);
	let open = $state(false);
	let btn: HTMLButtonElement | null = $state(null);
	let pop: HTMLElement | null = $state(null);
	let timer: ReturnType<typeof setTimeout> | undefined;
	let release: (() => void) | null = null;

	function set(next: boolean) {
		clearTimeout(timer);
		if (next === open) return;
		open = next;
		release?.();
		// Back closes it, but it is not a sheet: the toaster stays put.
		release = next ? holdBack(() => set(false), { sheet: false }) : null;
	}
	const later = (next: boolean) => {
		clearTimeout(timer);
		timer = setTimeout(() => set(next), next ? HOVER_OPEN_MS : 0);
	};
	function outside(e: Event) {
		const at = e.target as Node | null;
		if (open && at && !btn?.contains(at) && !pop?.contains(at)) set(false);
	}
	function onkey(e: KeyboardEvent) {
		if (e.key !== 'Escape' || !open) return;
		set(false);
		btn?.focus();
	}
	onDestroy(() => {
		clearTimeout(timer);
		release?.();
	});
</script>

<svelte:document onpointerdown={outside} onkeydown={onkey} />

<svelte:element this={heading ? 'div' : 'span'} class="dp-lab"
	>{#if !bare}<svelte:element
			this={heading ?? 'span'}
			id={labId}
			aria-describedby={popId}
			tabindex={heading ? -1 : undefined}>{label}</svelte:element
		>{/if}<button
		bind:this={btn}
		class="dp-i"
		type="button"
		aria-label={about ?? kit.infoPop.about(label)}
		aria-expanded={open}
		aria-controls={popId}
		onclick={() => set(!open)}
		onpointerenter={hover ? (e) => e.pointerType === 'mouse' && later(true) : undefined}
		onpointerleave={hover ? (e) => e.pointerType === 'mouse' && later(false) : undefined}
		onfocus={hover ? () => later(true) : undefined}
		onblur={hover ? () => later(false) : undefined}><Info aria-hidden="true" /></button
	></svelte:element
><span bind:this={pop} class="dp-pop" id={popId} role="note" hidden={!open}>{text}</span>

<style>
	.dp-lab {
		display: inline-flex;
		align-items: center;
	}
	/* The prototype's `.ibtn.info` (lean P1 reuses `.ibtn`): a raised round 48 px button, `2xs` after the label. */
	.dp-i {
		display: inline-grid;
		place-items: center;
		flex: none;
		width: var(--enc-size-tap);
		height: var(--enc-size-tap);
		margin-inline-start: var(--enc-space-2xs);
		padding: 0;
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: 50%;
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-primary);
		cursor: pointer;
	}
	.dp-i :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	.dp-pop {
		display: block;
		margin: var(--enc-space-2xs) 0 0;
		padding: var(--enc-space-xs) var(--enc-space-sm);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-raised);
		box-shadow: var(--enc-depth-toast);
		color: var(--enc-color-text-primary);
		/* Body face even inside a sign-face heading (#3864): the hint is quiet. */
		font-family: var(--enc-font-family-body);
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-regular);
		letter-spacing: normal;
		text-transform: none;
		max-width: 28em;
	}
	.dp-pop[hidden] {
		display: none;
	}
</style>
