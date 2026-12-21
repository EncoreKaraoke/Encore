<!-- The chip part (#5852 PR 6): one plate for the phone's singer chip (02 C7) and the TV's chips (SHARED §3), its
  outline, type step and edge spacing. What sits inside is the caller's: avatars, icons, names, tags. No words of
  its own. `bare` drops the plate and keeps the row (the TV's host chip, SHARED §7). Selectors stay at one class, as
  the screens that place a chip override it with `.x > .chip`. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';

	interface ChipProps extends HTMLAttributes<HTMLSpanElement> {
		surface: 'phone' | 'tv';
		/** The type step. Phone: sm and md the label, lg the title. TV: sm secondary (a cheer), md a name, lg a heading. */
		size?: 'sm' | 'md' | 'lg';
		/** What leads the content: an avatar sits closer to the edge than an icon. */
		lead?: 'avatar' | 'icon';
		/** The outline's colour. On the TV it is the Ring (04 §4.1), drawn only when set, dimmed by the phase. */
		ring?: string;
		/** The TV Ring at full strength, whatever the phase (an arriving singer). */
		full?: boolean;
		/** Someone not here: a dashed outline in the strong border colour, the text secondary. */
		dashed?: boolean;
		/** The text secondary. */
		muted?: boolean;
		/** No plate: the row alone, in the secondary text. */
		bare?: boolean;
		children: Snippet;
	}

	let {
		surface,
		size = 'md',
		lead = 'avatar',
		ring,
		full = false,
		dashed = false,
		muted = false,
		bare = false,
		class: cls = '',
		children,
		...rest
	}: ChipProps = $props();
</script>

<span
	{...rest}
	class={['chip', cls]}
	data-surface={bare ? undefined : surface}
	data-size={size}
	data-lead={lead}
	data-ring={ring ? '' : undefined}
	data-full={full ? '' : undefined}
	data-dashed={dashed ? '' : undefined}
	data-muted={muted ? '' : undefined}
	data-bare={bare ? '' : undefined}
	style:--ring={ring}
>
	{@render children()}
</span>

<style>
	.chip {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-xs);
	}
	.chip:where([data-surface]) {
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-primary);
		font-weight: var(--enc-font-weight-semibold);
	}

	.chip:where([data-surface='phone']) {
		max-width: 100%;
		min-width: 0;
		padding: var(--enc-space-2xs) var(--enc-space-base) var(--enc-space-2xs) var(--enc-space-2xs);
		border-radius: var(--enc-radius-pill);
		border: var(--enc-border-line) solid var(--ring);
		font-size: var(--enc-font-size-phone-label);
	}
	.chip:where([data-surface='phone'][data-size='lg']) {
		padding-right: var(--enc-space-xl);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-title);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		--enc-glow-color: var(--ring);
		box-shadow: var(--enc-glow-md);
	}

	.chip:where([data-surface='tv']) {
		--strength: var(--enc-phase-glow-strength, 1);
		padding: var(--enc-space-3xs) var(--enc-space-md) var(--enc-space-3xs) var(--enc-space-3xs);
		border: var(--enc-border-tv-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-tv-pill);
		font-family: var(--enc-font-family-body);
		font-size: var(--enc-font-size-tv960-name);
		line-height: var(--enc-font-line-height-tv-name);
		white-space: nowrap;
	}
	.chip:where([data-surface='tv'][data-lead='icon']) {
		padding-left: var(--enc-space-xs);
	}
	.chip:where([data-surface='tv'][data-size='sm']) {
		font-size: var(--enc-font-size-tv960-secondary);
	}
	.chip:where([data-surface='tv'][data-size='lg']) {
		font-size: var(--enc-font-size-tv960-heading);
	}
	/* The Ring: no blur; the phase dims the outline only, so the name stays at full contrast (TV-19). */
	.chip:where([data-surface='tv'][data-ring]) {
		--enc-ring-color: var(--ring);
		--enc-ring-strength: var(--strength);
		border: var(--enc-border-tv-tube) solid var(--ring);
		outline: var(--enc-border-tv-hairline) solid var(--enc-ring-outline);
		outline-offset: var(--enc-border-tv-tube);
	}
	.chip:where([data-full]) {
		--strength: 1;
	}

	.chip:where([data-dashed]) {
		border-style: dashed;
		border-color: var(--enc-color-border-strong);
	}
	.chip:where([data-dashed], [data-muted]) {
		color: var(--enc-color-text-secondary);
	}

	.chip:where([data-bare]) {
		flex: none;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-secondary);
		white-space: nowrap;
	}
</style>
