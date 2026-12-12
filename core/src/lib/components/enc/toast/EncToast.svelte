<!-- One S-05 toast (02 C9, C-TST-01): one sentence, at most one button, an optional "On the TV" line (a guest's
  drops it at 130 %). Undo sends the inverse op; too late swaps the toast to "Too late to undo" for 2.5 s. Never takes
  focus; Escape inside closes it, and focus goes back where it was. -->
<script lang="ts">
	import Info from '$lib/components/enc/icons/Info.svelte';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import Browse from '$lib/components/enc/icons/Browse.svelte';
	import DotLine from '$lib/components/enc/DotLine.svelte';
	import { durations } from '$lib/design/tokens';
	import { t } from '$lib/copy';
	import { dismiss, hold, replace, sayFailed, sayUndone, type ToastContent } from './toast';
	import { sendUndo } from './undo';
	import { party } from '$lib/party/store.svelte';

	let { id, content }: { id: string; content: ToastContent } = $props();

	// S-05 §6: a toast never takes focus; when it closes with focus inside, focus goes back where it was before Tab
	// moved in, else to the page's first heading.
	let root = $state<HTMLElement>();
	let height = $state(0);
	// Sonner's own wrapper (`li[data-sonner-toast]`, tabbable) is part of the toast too.
	const inside = (el: Element | null) => !!el && !!(root?.closest('[data-sonner-toast]') ?? root)?.contains(el);
	// The last focus outside the toast, from the moment it is up (the opener, or wherever Tab passed through).
	let before: HTMLElement | null = document.activeElement instanceof HTMLElement ? document.activeElement : null;
	$effect(() => {
		const track = (e: FocusEvent) => {
			if (e.target instanceof HTMLElement && !inside(e.target)) before = e.target;
		};
		document.addEventListener('focusin', track);
		return () => document.removeEventListener('focusin', track);
	});
	function giveFocusBack(): void {
		if (!inside(document.activeElement)) return;
		// Under an open sheet, its heading: the page's is behind the sheet's focus trap (#5503).
		const modal = [...document.querySelectorAll('[aria-modal="true"][data-state="open"]')].at(-1) ?? document;
		const back = before?.isConnected
			? before
			: (modal.querySelector<HTMLElement>('h1, h2') ?? (modal instanceof HTMLElement ? modal : null));
		if (back && !back.hasAttribute('tabindex') && !back.matches('a, button, input, select, textarea'))
			back.setAttribute('tabindex', '-1');
		back?.focus();
	}
	$effect(() => giveFocusBack);
	function close(): void {
		giveFocusBack();
		dismiss(id);
	}

	let pending = $state(false);
	// The Undo didn't go through (no sender, or it threw): the toast stays, says so, and Undo works again.
	let failed = $state(false);
	// The toaster reads the toast out from its own regions: an Undo that fails in place is read as a failure is.
	$effect(() => {
		if (failed) sayFailed(id, t.state.couldntSave);
	});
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

	// S-05 §6: offline, an Undo that needs the box is disabled with the reason; nothing is queued.
	const waits = $derived(
		content.kind === 'undo' && party.connection !== 'online' && !(content.op?.kind === 'local' && content.op.offline)
	);
	const waitId = $props.id();

	// G-20 §7, AT-09 (#4964): a line Undo expires the moment the song on stage changes, not only when it's tapped.
	const stageMoved = $derived(
		content.kind === 'undo' &&
			content.op?.kind === 'line' &&
			content.op.onStage !== undefined &&
			content.op.onStage !== (party.now?.turnId ?? null)
	);
	// An Undo that went through is done: a skip's Undo moves the stage itself, which is no reason to say too late (#5147).
	let undone = $state(false);
	$effect(() => {
		if (stageMoved && !pending && !undone) expire(t.toast.why.songChanged);
	});
	const expire = (why: string) =>
		replace(id, { kind: 'info', message: t.toast.tooLate(why), opts: { icon: Info } }, durations['toast-expired']);

	async function press(): Promise<void> {
		if (pending || waits) return;
		if (content.kind === 'action') return void (content.onaction?.() !== false && close());
		if (content.kind === 'fail') return void (content.onretry?.(), close());
		pending = true;
		// Cleared for the retry, so an Undo that fails again is read out again (#4760 review).
		failed = false;
		const result = await sendUndo(content.op!).catch(() => null);
		pending = false;
		failed = result === null;
		if (result === null) return;
		// Locked: C-24's sheet already says why (S-05 §11).
		if (result.ok && result.said) sayUndone(result.said);
		if (result.ok || 'locked' in result) return ((undone = true), close());
		if (!('line' in result)) return expire(result.why);
		replace(id, { kind: 'info', message: result.line, opts: { icon: Info } }, durations['toast-expired']);
	}
</script>

<!-- No role: the toaster's own regions read the toast out (#4704 review). Escape here only closes it from its Undo. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	bind:this={root}
	bind:offsetHeight={height}
	style:--enc-toast-h="{height}px"
	class="enc-toast"
	data-region="toast"
	data-kind={content.kind}
	data-host={party.me?.isHost ? '' : undefined}
	onkeydown={(e) => {
		if (e.key !== 'Escape') return;
		e.stopPropagation();
		close();
	}}
	onfocuscapture={() => hold(id, true)}
	onfocusout={(e) => !root?.contains(e.relatedTarget as Node | null) && hold(id, false)}
	onpointerenter={(e) => e.pointerType === 'mouse' && hold(id, true)}
	onpointerleave={(e) => e.pointerType === 'mouse' && !root?.contains(document.activeElement) && hold(id, false)}
>
	<p class="msg">
		<span class="head">
			{#if Icon}<Icon aria-hidden="true" class="icon" />{/if}
			<span class={['text', !failed && content.opts.lead && 'lead']}
				><DotLine text={failed ? t.state.couldntSave : content.message} lead={!failed && !!content.opts.lead} /></span
			>
		</span>
		{#if content.opts.tv}
			<span class="tv"><Browse aria-hidden="true" class="icon-xs" />{t.toast.onTv(content.opts.tv)}</span>
		{/if}
	</p>
	{#if button}
		<button
			type="button"
			class="act"
			disabled={pending || waits}
			aria-describedby={waits ? waitId : undefined}
			onclick={press}>{button}</button
		>
		{#if waits}<span id={waitId} class="sr-only">{t.state.conn.wait}</span>{/if}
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
		/* Not sonner's inherited `anywhere`, which let the message's width ignore its words (#5222). */
		overflow-wrap: break-word;
		animation: enc-toast-rise var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
		/* R2-26: taller than the room above the open drawer (EncToaster's `--enc-toast-room`), it drops to start at the
		   room's top, over the drawer, rather than off screen. No room set: it stays where sonner puts it. */
		translate: 0 max(0px, var(--enc-toast-h, 0px) - var(--enc-toast-room, 100dvh));
	}
	/* At least the icon and the message's longest word wide (`.head`, its TV line under it), up to the
	   whole toast: when that and the action don't fit side by side (200 %), the action drops under it rather than
	   breaking a word (#5222). A word wider than the toast still breaks, `.text` being free to shrink. */
	.msg {
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-2xs);
		flex: 1 1 calc(var(--enc-size-tile-rail) * 1.2);
		max-width: 100%;
		margin: 0;
	}
	/* The icon and the message, one row that never wraps, so its min-content is the icon and the longest word together;
	   the TV line under it. A wrapping row let a host's message shrink past a long name beside its icon, which then
	   broke ("Christopher's" at 320 × 130 %). */
	.head {
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
	}
	.msg :global(.icon) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	/* A message that wraps stays beside its icon, as the prototype's toast (H-08's prompt), not on a line under it. */
	.text {
		flex: 1 1 0;
		min-width: 0;
	}
	/* The body face stops at semibold, so a bold lead on the semibold toast drew the same; the rest goes regular
	   instead, and the lead reads bolder (H-08 §3, #5387 nit 10). */
	.lead :global(.it:not(b)) {
		font-weight: var(--enc-font-weight-regular);
	}
	.tv {
		display: flex;
		align-items: center;
		gap: var(--enc-space-2xs);
		font-size: var(--enc-font-size-phone-small);
		font-weight: 400;
	}
	/* Its TV line too, under the message (app.js `.tt`). */
	.msg:has(> .head > :global(.icon)) > .tv {
		padding-inline-start: calc(var(--enc-size-icon-sm) + var(--enc-space-xs));
	}
	/* R3-15: at 130 % a guest's toast drops the TV line; the host keeps it. */
	:global(html[data-text='130']) .enc-toast:not([data-host]) .tv {
		display: none;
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
