<!-- shadcn-svelte@1.6.1, patched per 02 §7's five deviations (ENC-DS-008): no tw-animate classes, no ring, shadow or
  blur, token radius and surfaces, the one [data-ui='enc'] focus ring, text-phone-* sizes. The size sits outside cn()
  because twMerge reads text-phone-* as a colour (README §6). The close is a plain button: the shared Button keeps its
  old focus ring until phase 9. Closed content is unmounted (bits-ui's default).
  shortcut: no open/close motion yet; add the motion.ms('ui') fade once the DS-006 helper is on main. -->
<script lang="ts">
	import { Dialog as DialogPrimitive } from 'bits-ui';
	import XIcon from '@lucide/svelte/icons/x';
	import { t } from '$lib/copy';
	import { cn, type WithoutChildrenOrChild } from '$lib/utils.js';
	import DialogOverlay from './dialog-overlay.svelte';
	import DialogPortal from './dialog-portal.svelte';
	import type { Snippet } from 'svelte';
	import type { ComponentProps } from 'svelte';

	let {
		ref = $bindable(null),
		class: className,
		portalProps,
		children,
		showCloseButton = true,
		...restProps
	}: WithoutChildrenOrChild<DialogPrimitive.ContentProps> & {
		portalProps?: WithoutChildrenOrChild<ComponentProps<typeof DialogPortal>>;
		children: Snippet;
		showCloseButton?: boolean;
	} = $props();
</script>

<DialogPortal {...portalProps}>
	<DialogOverlay />
	<DialogPrimitive.Content
		bind:ref={ref}
		data-slot="dialog-content"
		data-ui="enc"
		class={[
			cn(
				'fixed top-1/2 left-1/2 z-50 grid w-[calc(100%-2*var(--enc-space-base))] max-w-panel -translate-x-1/2 -translate-y-1/2 gap-enc-base rounded-enc-md border-hairline border-border-subtle bg-surface-base p-enc-lg text-text-primary',
				className
			),
			'text-phone-body'
		]}
		{...restProps}
	>
		{@render children?.()}
		{#if showCloseButton}
			<DialogPrimitive.Close
				data-slot="dialog-close"
				class="absolute top-enc-sm right-enc-sm grid size-enc-tap place-items-center rounded-enc-pill border-0 bg-transparent text-text-secondary [&_svg]:size-icon-sm"
			>
				<XIcon aria-hidden="true" />
				<span class="sr-only">{t.state.close}</span>
			</DialogPrimitive.Close>
		{/if}
	</DialogPrimitive.Content>
</DialogPortal>
