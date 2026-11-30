<!--
  The guide's "More" panel (#1464): a fine level and a way back to the room's. It sits in its host's own flow, below the
  Off / Low / Full row, never over the page, and closes on Escape or a tap outside. Loaded on first open, and styled
  inline for the reason GuideSegments is: the You're up flood renders it too. Design: docs/FRONTEND.md, the guide.
-->
<script lang="ts">
	import { onMount } from 'svelte';

	let {
		id,
		level,
		scope,
		onset,
		onclose
	}: {
		/** The panel's id, which the More key names in `aria-controls`; Escape hands focus back to that key. */
		id: string;
		/** The level that plays now, 0..1 (the room's when the song has none of its own). */
		level: number | null;
		/** The song it belongs to: a draft never carries onto the next one. */
		scope?: string;
		/** A level, or null for the room's. Returns false when the command never reached the wire. */
		onset: (level: number | null) => boolean | void;
		onclose: () => void;
	} = $props();

	// A drag sends at most this often; the release always sends the last value.
	const SEND_EVERY_MS = 150;
	// As GuideSegments' PRESS_HOLD_MS: a room that kept its level sends no change, so a draft may not outlive this.
	const DRAFT_HOLD_MS = 3000;

	let panel = $state<HTMLElement>();
	let range = $state<HTMLInputElement>();
	let draft = $state<number | null>(null);
	let lastSent = 0;
	let trailing: ReturnType<typeof setTimeout> | undefined;
	let hold: ReturnType<typeof setTimeout> | undefined;
	// While a drag is on, the room's echo of an earlier step must not pull the thumb back under the finger.
	let dragging = false;

	$effect(() => {
		void level;
		void scope;
		if (!dragging) draft = null;
	});

	const pct = $derived(Math.round((draft ?? level ?? 0) * 100));

	function send(p: number) {
		clearTimeout(trailing);
		lastSent = Date.now();
		if (onset(p / 100) === false) draft = null;
	}
	function oninput() {
		const p = Number(range!.value);
		draft = p / 100;
		clearTimeout(hold);
		const wait = SEND_EVERY_MS - (Date.now() - lastSent);
		if (wait <= 0) send(p);
		else {
			clearTimeout(trailing);
			trailing = setTimeout(() => send(p), wait);
		}
	}
	function onchange() {
		dragging = false;
		send(Number(range!.value));
		hold = setTimeout(() => (draft = null), DRAFT_HOLD_MS);
	}
	function roomDefault() {
		draft = null;
		onset(null);
	}

	function key(): HTMLElement | null {
		return document.querySelector(`[aria-controls="${id}"]`);
	}
	onMount(() => {
		range?.focus();
		const down = (e: PointerEvent) => {
			const t = e.target as Node;
			if (!panel?.contains(t) && !key()?.contains(t)) onclose();
		};
		const esc = (e: KeyboardEvent) => {
			if (e.key !== 'Escape') return;
			e.preventDefault();
			onclose();
			key()?.focus();
		};
		document.addEventListener('pointerdown', down, true);
		document.addEventListener('keydown', esc);
		return () => {
			document.removeEventListener('pointerdown', down, true);
			document.removeEventListener('keydown', esc);
			clearTimeout(trailing);
			clearTimeout(hold);
		};
	});
</script>

<div
	id={id}
	bind:this={panel}
	data-guide-more
	style:display="grid"
	style:gap="var(--step-8)"
	style:padding-bottom="var(--step-8)"
>
	<div style:display="flex" style:align-items="center" style:gap="var(--step-12)">
		<input
			bind:this={range}
			type="range"
			min="0"
			max="100"
			step="1"
			value={pct}
			aria-label="Guide"
			aria-valuetext="Guide {pct}%"
			oninput={oninput}
			onchange={onchange}
			onpointerdown={() => (dragging = true)}
			onpointerup={() => (dragging = false)}
			onpointercancel={() => (dragging = false)}
			ontouchcancel={() => (dragging = false)}
			style:flex="1"
			style:min-width="0"
			style:height="var(--tap)"
			style:margin="0"
			style:accent-color="currentColor"
			style:cursor="pointer"
		/>
		<span aria-hidden="true" style:min-width="3.5ch" style:text-align="end" style:font-weight="800">{pct}%</span>
	</div>
	<div>
		<button
			type="button"
			onclick={roomDefault}
			style:min-height="var(--tap)"
			style:padding="0 var(--step-16)"
			style:border="1.5px solid currentColor"
			style:border-radius="var(--round-pill)"
			style:background="none"
			style:color="inherit"
			style:font="inherit"
			style:font-size="var(--type-meta)"
			style:font-weight="600"
			style:cursor="pointer">Room default</button
		>
	</div>
</div>
