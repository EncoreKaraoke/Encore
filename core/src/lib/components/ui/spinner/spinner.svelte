<!--
  A rotating RING from a border, not the registry's spinning icon — a motion utility cannot honour Reduce
  Motion, and a tube-width ring needs no glyph dependency. `role="status"` with a default aria-label, because a
  spinner that announces nothing is invisible to a screen reader while a search runs.
-->
<script lang="ts">
	import { cn } from '$lib/utils.js';
	import type { HTMLAttributes } from 'svelte/elements';

	let {
		class: className,
		role = 'status',
		'aria-label': ariaLabel = 'Loading',
		...restProps
	}: HTMLAttributes<HTMLSpanElement> = $props();
</script>

<span role={role} aria-label={ariaLabel} data-slot="spinner" class={cn('encore-spinner', className)} {...restProps}
></span>

<style>
	.encore-spinner {
		display: inline-block;
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
		flex: none;
		border-radius: 50%;
		border: var(--enc-border-tube) solid var(--enc-color-border-subtle);
		border-top-color: var(--enc-color-accent-primary);
	}
	/* Motion is OPT-IN. A static ring is a fine resting state while a search runs. */
	@media (prefers-reduced-motion: no-preference) {
		.encore-spinner {
			animation: spin var(--enc-motion-duration-spin) linear infinite;
		}
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
</style>
