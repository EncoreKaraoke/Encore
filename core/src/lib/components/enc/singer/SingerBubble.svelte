<script lang="ts">
	// C7 bubble (02 C7): one person's initial on their slot colour. The name rides along for screen readers, and
	// SingerBubbles lists the names it stacks, so the colour is never alone (DS-06).
	import type { PersonView } from '$lib/party/types';
	import { personInitial, slotColour } from './singer';

	let { person, size = 'md' }: { person: PersonView; size?: 'sm' | 'md' | 'lg' } = $props();
</script>

<span class="bubble {size}" class:away={person.away} style="--c: {slotColour(person.slot)}" data-slot={person.slot}>
	<span aria-hidden="true">{personInitial(person)}</span>
	<span class="sr-only">{person.name}</span>
</span>

<style>
	.bubble {
		flex: none;
		width: var(--enc-size-avatar);
		height: var(--enc-size-avatar);
		display: grid;
		place-items: center;
		border-radius: 50%;
		background: var(--c);
		box-shadow: 0 0 0 var(--enc-border-tube) var(--enc-color-bg);
		color: var(--enc-color-text-on-neon);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-min);
		font-weight: var(--enc-font-weight-black);
	}
	.sm {
		width: var(--enc-size-avatar-sm);
		height: var(--enc-size-avatar-sm);
	}
	.lg {
		width: var(--enc-size-avatar-lg);
		height: var(--enc-size-avatar-lg);
		font-size: var(--enc-font-size-phone-title);
	}
	.away {
		background: var(--enc-color-bg);
		border: var(--enc-border-tube) solid var(--c);
		color: var(--c);
	}
	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
</style>
