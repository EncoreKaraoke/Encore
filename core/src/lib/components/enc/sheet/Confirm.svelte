<!-- S-06 Confirm on ResponsiveSheet (02 C9): a question, one sentence of what happens, confirm, the optional alt,
  Cancel. No default button. While working, Cancel, ×, Escape and the scrim do nothing, and a second tap sends nothing. -->
<script lang="ts">
	import type { Component } from 'svelte';
	import { Button } from '$lib/components/ui/button';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import { t } from '$lib/copy';
	import ResponsiveSheet from './ResponsiveSheet.svelte';
	import { holdBack } from './back-hold';

	interface Props {
		open: boolean;
		title: string;
		body: string;
		bullets?: string[];
		footnote?: string;
		confirmLabel: string;
		danger?: boolean;
		onconfirm: () => Promise<void>;
		oncancel: () => void;
		icon?: Component;
		alt?: { label: string; icon?: Component; onselect: () => Promise<void> };
	}
	let {
		open = $bindable(),
		title,
		body,
		bullets,
		footnote,
		confirmLabel,
		danger = true,
		onconfirm,
		oncancel,
		icon: Icon,
		alt
	}: Props = $props();

	// The screen underneath already shows these outcomes, so the sheet just closes (S-06 §5).
	const CLOSE_ON = new Set(['locked', 'stale', 'not_found']);
	const bodyId = $props.id();
	let busy = $state<'confirm' | 'alt' | null>(null);
	let failed = $state(false);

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
		if (busy) return;
		busy = which;
		failed = false;
		try {
			await op();
			open = false;
		} catch (err) {
			const code = (err as { code?: unknown } | null)?.code;
			if (typeof code === 'string' && CLOSE_ON.has(code)) {
				open = false;
				oncancel();
			} else failed = true;
		} finally {
			busy = null;
		}
	}
</script>

<ResponsiveSheet
	bind:open={open}
	title={title}
	role="alertdialog"
	busy={busy !== null}
	onclose={oncancel}
	aria-describedby={bodyId}
	data-region="confirm"
>
	{#if failed}
		<p class="plate" role="alert"><Alert aria-hidden="true" />{t.state.couldntSave}</p>
	{/if}
	<p id={bodyId}>{body}</p>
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
			loadingLabel={confirmLabel}
			aria-disabled={busy !== null && busy !== 'confirm'}
			onclick={() => run('confirm', onconfirm)}
			data-confirm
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
				aria-disabled={busy !== null && busy !== 'alt'}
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
			{t.state.cancel}
		</Button>
	{/snippet}
</ResponsiveSheet>

<style>
	p,
	ul {
		margin-block-end: var(--enc-space-sm);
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
