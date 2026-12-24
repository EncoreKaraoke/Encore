<!-- S-06 Confirm on ResponsiveSheet (02 C9): a question, one sentence of what happens, confirm, the optional alt,
  Cancel. No default button. While working, Cancel, ×, Escape and the scrim do nothing, and a second tap sends nothing.
  Offline, confirm and alt wait; a locked action (or a `locked` reject) closes it and opens C-24 (S-06 §5). -->
<script lang="ts">
	import type { Component } from 'svelte';
	import { Button } from '$lib/components/ui/button';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import { kitWords } from '../kit-words';
	import ResponsiveSheet from './ResponsiveSheet.svelte';
	import { holdBack } from './back-hold';

	interface Props {
		open: boolean;
		title: string;
		body: string;
		bullets?: string[];
		footnote?: string;
		confirmLabel: string;
		/** The confirm's words while it works ("Clearing…", DL-BLD-307); else its label stays. */
		loadingLabel?: string;
		danger?: boolean;
		onconfirm: () => Promise<void>;
		oncancel: () => void;
		icon?: Component;
		alt?: { label: string; icon?: Component; onselect: () => Promise<void> };
		/** S-06 §5: the phone is offline; confirm and alt wait, saying why. */
		offline?: boolean;
		/** The words for `offline`, when the screen has its own (the admin's `offReason`, ADM-SH-21). */
		offlineReason?: string;
		/** S-06 §5: the action is locked by the room's host now. Opening, or turning locked while open, closes the confirm
		 *  and calls `onlocked` (C-24), as a `locked` reject does: never a silent failure. */
		locked?: boolean;
		onlocked?: () => void;
		/** ENC-NGF-004: a next-gen destructive confirm, a centred alert on phone too (wide is a dialog already). */
		alert?: boolean;
	}
	let {
		open = $bindable(),
		title,
		body,
		bullets,
		footnote,
		confirmLabel,
		loadingLabel,
		danger = true,
		onconfirm,
		oncancel,
		icon: Icon,
		alt,
		offline = false,
		offlineReason,
		locked = false,
		onlocked,
		alert = false
	}: Props = $props();
	const w = kitWords().confirm;

	// The screen underneath already shows these outcomes, so the sheet just closes (S-06 §5). `room_ended`: the night
	// ended under it, and the layout's `room.ended` takes the phone to S-07 with no "Couldn't save" first (H-09 §5).
	const CLOSE_ON = new Set(['locked', 'stale', 'not_found', 'room_ended']);
	/** The plate's words: Too many tries for `rate_limited`. A `forbidden` (not the host any more) has no Try again, as
	 *  trying again can't work: AR-27's line for it (`errorCopy`), until 01 §8 keys its own `errors.forbidden`. */
	function plateFor(code: unknown): string {
		if (code === 'rate_limited') return w.rateLimited;
		return code === 'forbidden' ? w.couldntSaveShort : w.couldntSave;
	}
	// S-01 §6 (#5130): offline the confirm is C8's `offline` (aria-disabled, a tap toasts, the banner says why). A
	// screen's own `offlineReason` still shows beside it.
	const waitReason = $derived(offline ? offlineReason : undefined);

	/** Closed by the room's host: the confirm goes, and C-24 says who locked it. */
	function lockedOut(): void {
		open = false;
		oncancel();
		onlocked?.();
	}
	$effect(() => {
		if (open && locked && !busy) lockedOut();
	});
	const bodyId = $props.id();
	let busy = $state<'confirm' | 'alt' | null>(null);
	/** The plate after a refusal: Too many tries for a `rate_limited`, else Couldn't save. */
	let failed = $state<string | null>(null);

	// AR-34: no history entry, so Back closes it in place while it shows (the shell's sheet host). Working, Back still
	// stays on the page but closes nothing, as Cancel does.
	$effect(() => {
		if (!open) return;
		return holdBack(() => {
			if (busy) return;
			open = false;
			oncancel();
		});
	});

	async function run(which: 'confirm' | 'alt', op: () => Promise<void>): Promise<void> {
		// Offline: the confirm's reason says why once, and the alt waits with it (aria-disabled, no second reason).
		if (busy || offline) return;
		busy = which;
		failed = null;
		try {
			await op();
			open = false;
		} catch (err) {
			const code = (err as { code?: unknown } | null)?.code;
			if (code === 'locked') lockedOut();
			else if (typeof code === 'string' && CLOSE_ON.has(code)) {
				open = false;
				oncancel();
			} else failed = plateFor(code);
		} finally {
			busy = null;
		}
	}
</script>

<ResponsiveSheet
	bind:open={open}
	title={title}
	role="alertdialog"
	centred={alert}
	busy={busy !== null}
	onclose={oncancel}
	aria-describedby={body ? bodyId : undefined}
	data-region="confirm"
>
	{#if failed}
		<p class="plate" role="alert"><Alert aria-hidden="true" />{failed}</p>
	{/if}
	<!-- An empty body (End the night with none waiting, R5-56) is not drawn, so nothing points at it (#5279). An empty
	  `<p>` has no height, so the sheet looks as the prototype's. -->
	{#if body}<p id={bodyId}>{body}</p>{/if}
	{#if bullets?.length}
		<ul class="bullets">
			{#each bullets as b (b)}<li>{b}</li>{/each}
		</ul>
	{/if}
	{#if footnote}<p class="footnote">{footnote}</p>{/if}
	{#snippet footer()}
		<Button
			variant={danger ? 'danger' : 'primary'}
			size="action"
			block
			loading={busy === 'confirm'}
			loadingLabel={loadingLabel ?? confirmLabel}
			disabled={!!waitReason}
			disabledReason={waitReason}
			offline={offline && !waitReason}
			aria-disabled={offline || (busy !== null && busy !== 'confirm')}
			onclick={() => run('confirm', onconfirm)}
			data-confirm
			data-solid={(alert && danger) || undefined}
		>
			{#if Icon}<Icon aria-hidden="true" />{/if}{confirmLabel}
		</Button>
		{#if alt}
			<Button
				variant="secondary"
				size="action"
				block
				loading={busy === 'alt'}
				loadingLabel={alt.label}
				aria-disabled={offline || (busy !== null && busy !== 'alt')}
				onclick={() => run('alt', alt.onselect)}
				data-alt
			>
				{#if alt.icon}<alt.icon aria-hidden="true" />{/if}{alt.label}
			</Button>
		{/if}
		<Button
			variant="quiet"
			size="action"
			block
			aria-disabled={busy !== null}
			onclick={() => !busy && ((open = false), oncancel())}
			data-cancel
		>
			{w.cancel}
		</Button>
	{/snippet}
</ResponsiveSheet>

<style>
	/* The prototype's `.sbody` gap: a step between blocks and none after the last, which the footer's padding owns. */
	:is(p, ul) + :is(p, ul) {
		margin-block-start: var(--enc-space-base);
	}
	/* The prototype's every `p` wraps `pretty`: the body's last word never sits alone on its line (G-24). */
	p {
		text-wrap: pretty;
	}
	/* ENC-NGF-004: the alert's destructive action is the prototype's solid red `.btn.d`. Unlayered, over the variant's
	   utilities. */
	:global(button[data-confirm][data-solid]) {
		background: var(--enc-color-status-error-fg);
		border-color: var(--enc-color-status-error-fg);
		color: var(--enc-color-text-on-neon);
	}
	.bullets {
		padding-inline-start: var(--enc-space-base);
	}
	.footnote {
		font-size: var(--enc-font-size-phone-small);
	}
	.plate {
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		padding: var(--enc-space-sm);
		border-radius: var(--enc-radius-sm);
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-primary);
	}
	.plate :global(svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-status-error-fg);
	}
</style>
