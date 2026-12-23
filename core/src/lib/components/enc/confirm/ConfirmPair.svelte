<!-- ENC-NGW-002 ConfirmPair (wide.md §2 Confirm in place, F-102): on the canvas the asking row becomes "question ·
  Cancel · yes", one height and top for both buttons, the question wrapping and never clipped. Focus goes to Cancel,
  which (or Escape) puts the row back. The yes works as S-06's confirm does: busy until the server answers, a
  `locked` reject hands over to C-24, a refusal the page already shows just closes it, any other says Couldn't save. -->
<script lang="ts" module>
	/** One ask at a time, as the sheet was: a new pair puts the open one's row back (unless its yes is waiting). */
	let open: (() => void) | null = null;
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import { Button } from '$lib/components/ui/button';
	import Alert from '../icons/Alert.svelte';
	import { kitWords } from '../kit-words';

	interface Props {
		question: string;
		confirmLabel: string;
		danger?: boolean;
		/** S-06 §5: offline, the yes waits (aria-disabled), as the sheet's does. */
		offline?: boolean;
		onconfirm: () => Promise<void>;
		oncancel: () => void;
		onlocked?: () => void;
	}
	let { question, confirmLabel, danger = true, offline = false, onconfirm, oncancel, onlocked }: Props = $props();
	const w = kitWords().confirm;
	const CLOSE_ON = new Set(['stale', 'not_found', 'room_ended']);

	let cancel = $state<HTMLButtonElement | null>(null);
	let row: HTMLElement | undefined = $state();
	let busy = $state(false);
	let failed = $state<string | null>(null);
	onMount(() => {
		open?.();
		const mine = () => no();
		open = mine;
		cancel?.focus();
		// wide.md §4: the ask scrolls into view.
		row?.scrollIntoView({ block: 'nearest' });
		return () => {
			if (open === mine) open = null;
		};
	});

	async function yes(): Promise<void> {
		if (busy || offline) return;
		busy = true;
		failed = null;
		try {
			await onconfirm();
		} catch (err) {
			const code = (err as { code?: unknown } | null)?.code;
			if (code === 'locked') {
				oncancel();
				onlocked?.();
			} else if (typeof code === 'string' && CLOSE_ON.has(code)) oncancel();
			else failed = code === 'rate_limited' ? w.rateLimited : w.couldntSave;
		} finally {
			busy = false;
		}
	}
	const no = () => !busy && oncancel();
	// As the sheet did, Escape puts the row back with focus anywhere on the page, but not from another layer's own
	// dialog or menu, which Escape closes first.
	const away = (e: KeyboardEvent) =>
		e.key === 'Escape' &&
		!e.defaultPrevented &&
		!(e.target as Element | null)?.closest?.('[role="dialog"], [role="alertdialog"], [role="menu"]') &&
		no();
</script>

<svelte:window onkeydown={away} />

<div
	class="cpair"
	role="group"
	aria-label={question}
	data-region="confirm-pair"
	bind:this={row}
	onkeydown={(e) => e.key === 'Escape' && (e.stopPropagation(), no())}
>
	<p class="q">{question}</p>
	<span class="bs">
		<Button variant="secondary" size="tap" bind:ref={cancel} aria-disabled={busy || undefined} onclick={no} data-cancel
			>{w.cancel}</Button
		>
		<Button
			variant={danger ? 'danger' : 'primary'}
			size="tap"
			loading={busy}
			loadingLabel={confirmLabel}
			offline={offline}
			onclick={yes}
			data-confirm>{confirmLabel}</Button
		>
	</span>
	{#if failed}<p class="fail" role="alert"><Alert aria-hidden="true" />{failed}</p>{/if}
</div>

<style>
	.cpair {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-sm) var(--enc-space-md);
		min-height: var(--enc-size-tap);
		/* The row's own inset at the start, as SettingsRow's; the buttons sit closer to the card's end. */
		padding: var(--enc-space-xs) var(--enc-space-xs) var(--enc-space-xs) var(--enc-space-base);
	}
	.q {
		flex: 1 1 12rem;
		min-width: 0;
		margin: 0;
		overflow-wrap: anywhere;
	}
	/* One top and one height for both (AT-W-05): a row of two, never wrapped apart. */
	.bs {
		display: inline-flex;
		align-items: stretch;
		gap: var(--enc-space-sm);
		margin-inline-start: auto;
	}
	.fail {
		flex-basis: 100%;
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		margin: 0;
		color: var(--enc-color-status-error-fg);
		font-size: var(--enc-font-size-phone-small);
	}
	.fail :global(svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
	}
</style>
