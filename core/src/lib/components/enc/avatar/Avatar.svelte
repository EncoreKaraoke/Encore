<!-- The avatar part (#5852): one person's initial on their slot colour, as a disc (02 C7, SHARED §3). The phone's
  bubble and singer chip and the TV's chips, bubbles and intro dot draw on it. `away` rings it in the colour instead of
  filling it. Its size and the initial's size come from the caller, as custom properties, so a screen's own rule for
  the disc (`.x .bubble`) still wins over them. -->
<script lang="ts">
	import type { HTMLAttributes } from 'svelte/elements';
	import type { PersonView } from '$lib/party/types';
	import { personInitial, slotColour } from '../singer/singer';

	interface AvatarProps extends HTMLAttributes<HTMLElement> {
		person: Pick<PersonView, 'firstName' | 'name' | 'slot'>;
		/** The disc's width and height, a CSS length. */
		size: string;
		/** The initial's font size, a CSS length. */
		text: string;
		away?: boolean;
		/** No initial yet: the colour alone (a name not typed). */
		blank?: boolean;
		/** The name for screen readers; the initial is then hidden from them. */
		name?: string;
		tag?: 'span' | 'i';
		/** Take the colour (`--c`) from the parent that already paints it (the singer chip, the intro's ring), so the
		 *  colour stays on the element that carries the name. */
		inherit?: boolean;
	}

	let {
		person,
		size,
		text,
		away = false,
		blank = false,
		name,
		tag = 'span',
		inherit = false,
		class: cls = '',
		...rest
	}: AvatarProps = $props();
	const initial = $derived(blank ? '' : personInitial(person));
</script>

<svelte:element
	this={tag}
	{...rest}
	class={['avatar', cls]}
	data-away={away ? '' : undefined}
	style:--c={inherit ? undefined : slotColour(person.slot)}
	style:--avatar-size={size}
	style:--avatar-text={text}
>
	{#if name}<span aria-hidden="true">{initial}</span><span class="vh">{name}</span>{:else}{initial}{/if}
</svelte:element>

<style>
	.avatar {
		flex: none;
		display: grid;
		place-items: center;
		width: var(--avatar-size);
		height: var(--avatar-size);
		border-radius: 50%;
		background: var(--c);
		color: var(--enc-color-text-on-neon);
		font-family: var(--enc-font-family-sign);
		font-size: var(--avatar-text);
		font-style: normal;
		font-weight: var(--enc-font-weight-black);
		/* The initial's own line box, not the body's: the inherited one can run out of a small disc. */
		line-height: 1;
	}
	.avatar:where([data-away]) {
		background: var(--enc-color-bg);
		border: var(--enc-border-tube) solid var(--c);
		color: var(--c);
	}
	/* The app's `.vh`, here as well: the TV does not load the phone's stylesheet. */
	.vh {
		position: absolute;
		width: 1px;
		height: 1px;
		margin: -1px;
		padding: 0;
		border: 0;
		overflow: hidden;
		clip: rect(0 0 0 0);
		clip-path: inset(50%);
		white-space: nowrap;
	}
</style>
