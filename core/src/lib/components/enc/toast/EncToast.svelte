<!-- One S-05 toast (02 C9, C-TST-01): one sentence, at most one button, an optional "On the TV" line. Undo sends the
  inverse op; too late swaps the toast to "Too late to undo" for 2.5 s. Never takes focus; Escape inside closes it. -->
<script lang="ts">
	import Info from '$lib/components/enc/icons/Info.svelte';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import Browse from '$lib/components/enc/icons/Browse.svelte';
	import { durations } from '$lib/design/tokens';
	import { t } from '$lib/copy';
	import { dismiss, replace, type ToastContent } from './toast';
	import { sendUndo } from './undo';

	let { id, content }: { id: string; content: ToastContent } = $props();

	let pending = $state(false);
	// The Undo didn't go through (no sender, or it threw): the toast stays, says so, and Undo works again.
	let failed = $state(false);
	const Icon = $derived(failed ? Alert : (content.opts.icon ?? (content.kind === 'fail' ? Alert : undefined)));
	const button = $derived(
		content.kind === 'undo'
			? t.toast.undo
			: content.kind === 'action'
				? content.label
				: content.kind === 'fail' && content.onretry
					? t.state.tryAgain
					: null
	);

	async function press(): Promise<void> {
		if (pending) return;
		if (content.kind === 'action') return void (content.onaction?.(), dismiss(id));
		if (content.kind === 'fail') return void (content.onretry?.(), dismiss(id));
		pending = true;
		const result = await sendUndo(content.op!).catch(() => null);
		pending = false;
		failed = result === null;
		if (result === null) return;
		if (result.ok) return dismiss(id);
		replace(
			id,
			{ kind: 'info', message: t.toast.tooLate(result.why), opts: { icon: Info } },
			durations['toast-expired']
		);
	}
</script>

<div
	class="enc-toast"
	data-ui="enc"
	data-region="toast"
	data-kind={content.kind}
	role={content.kind === 'fail' || failed ? 'alert' : 'status'}
	onkeydown={(e) => e.key === 'Escape' && dismiss(id)}
>
	<p class="msg">
		{#if Icon}<Icon aria-hidden="true" class="icon" />{/if}
		<span>{failed ? t.state.couldntSave : content.message}</span>
		{#if content.opts.tv}
			<span class="tv"><Browse aria-hidden="true" class="icon-xs" />{t.toast.onTv(content.opts.tv)}</span>
		{/if}
	</p>
	{#if button}
		<button type="button" class="act" disabled={pending} onclick={press}>{button}</button>
	{/if}
</div>

<style>
	.enc-toast {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--enc-space-sm);
		width: 100%;
		min-height: var(--enc-size-action);
		padding: var(--enc-space-2xs) var(--enc-space-2xs) var(--enc-space-2xs) var(--enc-space-base);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-text-primary);
		color: var(--enc-color-text-on-paper);
		box-shadow: var(--enc-depth-toast);
		font-family: var(--enc-font-family-body);
		font-size: var(--enc-font-size-phone-body);
		font-weight: 600;
		animation: enc-toast-rise var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	.msg {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-2xs) var(--enc-space-xs);
		flex: 1 1 calc(var(--enc-size-tile-rail) * 1.2);
		min-width: 0;
		margin: 0;
	}
	.msg :global(.icon) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	.tv {
		display: flex;
		align-items: center;
		gap: var(--enc-space-2xs);
		flex-basis: 100%;
		font-size: var(--enc-font-size-phone-small);
		font-weight: 400;
	}
	.tv :global(.icon-xs) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
	}
	.act {
		flex: none;
		min-height: var(--enc-size-tap-min);
		min-width: var(--enc-size-tap-min);
		padding: 0 var(--enc-space-base);
		border: 0;
		border-radius: var(--enc-radius-sm);
		background: var(--enc-color-bg);
		color: var(--enc-color-text-primary);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-label);
		font-weight: 700;
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}
	.act:disabled {
		opacity: 0.6;
	}
	@keyframes enc-toast-rise {
		from {
			transform: translateY(var(--enc-space-base));
			opacity: 0;
		}
	}
</style>
