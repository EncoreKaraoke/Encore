<script lang="ts">
	// S-01 (02 C16, C-MOM-02): one in-flow line, never inside a sheet (ENC-NGSH-004). Lean (#3548): the word and Try
	// again alone, the same on Join and in the line.
	import { t } from '$lib/copy';
	import Button from '$lib/components/ui/button/button.svelte';
	import { BACKOFF_MS } from '$lib/party/client';
	import { focusPageHeading } from '$lib/components/enc/page-heading';
	import type { Connection } from '$lib/party/store.svelte';
	import type { BannerShow } from './useConnectionBanner.svelte';

	interface ConnectionBannerProps {
		connection: Connection;
		showFor: BannerShow;
		onretry: () => void;
	}

	let { connection, showFor, onretry }: ConnectionBannerProps = $props();

	// S-01 §5, §11: Try again is busy for one backoff step, and taps meanwhile are ignored.
	let retrying = $state(false);
	let retryTimer: ReturnType<typeof setTimeout> | undefined;
	function retry() {
		if (retrying) return;
		retrying = true;
		onretry();
		retryTimer = setTimeout(() => (retrying = false), BACKOFF_MS[0]);
	}
	$effect(() => () => clearTimeout(retryTimer));

	// S-01 §6: focus on Try again when the plate goes moves to the column's heading, not to the page's top.
	// Removing the focused button blurs it with no relatedTarget, so only a move to another element clears this.
	let hadFocus = false;
	const focusIn = () => (hadFocus = true);
	const focusOut = (e: FocusEvent) => void (e.relatedTarget && (hadFocus = false));
	$effect(() => {
		if (showFor === 'offline') return;
		retrying = false;
		if (!hadFocus) return;
		hadFocus = false;
		if (document.activeElement && document.activeElement !== document.body) return;
		focusPageHeading();
	});
</script>

<!-- No live region here: the line mounts with its words, so EncShell's StatusLine reads them (#5253). -->
{#if showFor === 'offline'}
	<div
		class="line warn"
		data-region="conn-banner"
		data-connection={connection}
		onfocusin={focusIn}
		onfocusout={focusOut}
	>
		<p>{t.state.conn.chip}</p>
		<Button variant="quiet" size="mini" loading={retrying} onclick={retry}>{t.state.tryAgain}</Button>
	</div>
{:else if showFor === 'back'}
	<div class="line ok" data-region="conn-banner">
		<p>{t.state.conn.connected}</p>
	</div>
{/if}

<style>
	/* ENC-NGSH-004 (room-offline, AT-SH-07): one slim line under the header, the prototype's `.bhero .strip`: the
	   words alone, no plate, no icon. Try again stays at its end, quiet, so the line keeps its one control. */
	.line {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap-min);
		color: var(--enc-color-text-primary);
		container-type: inline-size;
	}
	.ok {
		color: var(--enc-color-status-ok-fg);
	}
	/* One word ("Reconnecting…") that can't wrap, so it steps down to fit the line rather than run past it (#5223). */
	p {
		flex: 1;
		min-width: 0;
		margin: 0;
		font-size: min(var(--enc-font-size-phone-small), 10cqi);
		line-height: var(--enc-font-line-height-body);
	}
</style>
