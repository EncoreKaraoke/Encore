<!-- 00-shell §6 StatusChip: a C15 Tag with its state's icon. `off` is the one state C15 has no variant for: the
  neutral Tag with a clock. `spinner` swaps the icon for the spinner while the state is still settling. -->
<script lang="ts" module>
	export const STATUS_KINDS = ['ok', 'warn', 'no', 'off', 'info'] as const;
	export type StatusKind = (typeof STATUS_KINDS)[number];
</script>

<script lang="ts">
	import type { Component } from 'svelte';
	import Tag, { type TagVariant } from '$lib/components/enc/tag/Tag.svelte';
	import { Spinner } from '$lib/components/ui/spinner';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import Info from '$lib/components/enc/icons/Info.svelte';

	interface StatusChipProps {
		kind: StatusKind;
		text: string;
		spinner?: boolean;
		/** R5-104: the normal case is the icon alone; `text` is still read (admin.js `okMark`). */
		iconOnly?: boolean;
	}
	let { kind, text, spinner = false, iconOnly = false }: StatusChipProps = $props();

	const LOOK: Record<StatusKind, { variant: TagVariant; icon: Component }> = {
		ok: { variant: 'ok', icon: Check },
		warn: { variant: 'warn', icon: Alert },
		no: { variant: 'no', icon: Alert },
		off: { variant: 'neutral', icon: Clock },
		info: { variant: 'info', icon: Info }
	};
	const look = $derived(LOOK[kind]);
</script>

<span class="chip" data-kind={kind}>
	{#if iconOnly}
		<span class="bare"><look.icon aria-hidden="true" /><span class="vh">{text}</span></span>
	{:else}
		<Tag variant={look.variant} icon={spinner ? Spinner : look.icon} label={text} />
	{/if}
</span>

<style>
	.chip {
		display: inline-flex;
		min-width: 0;
		max-inline-size: 100%;
	}
	/* A status can be a sentence ("Offline · last seen 2 h 15 min ago"): it wraps rather than push the row wider. */
	.chip :global(.tag) {
		white-space: normal;
		overflow-wrap: anywhere;
	}
	/* admin.css `.status.ok`: the bare tick, no plate. shortcut: only `ok` is drawn bare; give the others their colour
	   here if one ever is. */
	.bare {
		display: inline-flex;
		color: var(--enc-color-status-ok-fg);
	}
	.bare :global(svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
	}
</style>
