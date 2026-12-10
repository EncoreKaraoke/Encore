<script lang="ts">
	// C7 bubble (02 C7): one person's initial on their slot colour. The name rides along for screen readers, and
	// SingerBubbles lists the names it stacks, so the colour is never alone (DS-06).
	import type { PersonView } from '$lib/party/types';
	import { personInitial, slotColour } from './singer';

	let { person, size = 'md' }: { person: PersonView; size?: 'sm' | 'md' | 'lg' } = $props();
</script>

<span class="bubble {size}" class:away={person.away} style="--c: {slotColour(person.slot)}" data-slot={person.slot}>
	<span aria-hidden="true">{personInitial(person)}</span>
	<span class="vh">{person.name}</span>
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
		color: var(--enc-color-text-on-neon);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-min);
		font-weight: var(--enc-font-weight-black);
		/* The initial's own line box, not the body's: at 130 % text the inherited one ran out of the 20 px circle. */
		line-height: 1;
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
</style>
