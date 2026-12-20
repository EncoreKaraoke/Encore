<script lang="ts">
	// C7 bubble (02 C7): one person's initial on their slot colour. The name rides along for screen readers, and
	// SingerBubbles lists the names it stacks, so the colour is never alone (DS-06).
	import type { PersonView } from '$lib/party/types';
	import Avatar from '../avatar/Avatar.svelte';

	let { person, size = 'md' }: { person: PersonView; size?: 'sm' | 'md' | 'lg' } = $props();

	const DISC = { sm: 'var(--enc-size-avatar-sm)', md: 'var(--enc-size-avatar)', lg: 'var(--enc-size-avatar-lg)' };
</script>

<Avatar
	person={person}
	size={DISC[size]}
	text={size === 'lg' ? 'var(--enc-font-size-phone-title)' : 'var(--enc-font-size-phone-min)'}
	away={person.away}
	name={person.name}
	class={['bubble', size, { away: person.away }]}
	data-slot={person.slot}
/>
