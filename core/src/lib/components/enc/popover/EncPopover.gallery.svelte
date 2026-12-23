<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'NG-F-popover', title: 'Next-gen popover and alert', surfaces: ['app'] };
</script>

<script lang="ts">
	// ENC-NGF-004 (shell.md §2, §4): rows ending in ⋯, each opening its menu anchored to it (above the ⋯ near the
	// bottom), and Leave the room's destructive alert. Gallery only until the screens that use them land. Song names
	// are sample data.
	import { t } from '$lib/copy';
	import Confirm from '../sheet/Confirm.svelte';
	import Down from '../icons/Down.svelte';
	import Clock from '../icons/Clock.svelte';
	import Close from '../icons/Close.svelte';
	import More from '../icons/More.svelte';
	import Up from '../icons/Up.svelte';
	import type { RowMenuItem } from '../line-row/RowMenu.svelte';
	import EncPopover from './EncPopover.svelte';

	const SONGS = ['Dancing Queen', 'Purple Rain', 'Valerie', 'Africa', 'Zombie', 'Jolene', 'Toxic', 'Shallow'];
	let open = $state<{ title: string; opener: HTMLElement } | null>(null);
	let picked = $state('');
	let leaving = $state(false);
	let left = $state(0);

	const items = (title: string): RowMenuItem[] => [
		{ label: t.line.menuMoveUp, icon: Up, onselect: () => (picked = `up:${title}`) },
		{ label: t.line.menuMoveDown, icon: Down, onselect: () => (picked = `down:${title}`) },
		{ label: t.line.menuLater, icon: Clock, onselect: () => (picked = `later:${title}`) },
		{
			label: t.line.menuRemoveFromLine,
			icon: Close,
			danger: true,
			apart: true,
			onselect: () => (picked = `remove:${title}`)
		}
	];
</script>

<div class="screen" data-part="rows" data-picked={picked}>
	<ul>
		{#each SONGS as title (title)}
			<li>
				<span>{title}</span>
				<button
					type="button"
					class="more"
					aria-haspopup="menu"
					aria-expanded={open?.title === title}
					aria-label={t.line.moreAria(title)}
					onclick={(e) => (open = open?.title === title ? null : { title, opener: e.currentTarget })}
				>
					<More aria-hidden="true" />
				</button>
			</li>
		{/each}
	</ul>
</div>
{#if open}
	<EncPopover
		label={t.line.moreAria(open.title)}
		items={items(open.title)}
		opener={open.opener}
		onclose={() => (open = null)}
	/>
{/if}

<div class="screen" data-part="alert" data-left={left}>
	<button type="button" class="leave" onclick={() => (leaving = true)}>{t.confirm.leave.yes}</button>
</div>
<Confirm
	bind:open={leaving}
	alert
	title={t.confirm.leave.title}
	body={t.confirm.leave.body}
	confirmLabel={t.confirm.leave.yes}
	onconfirm={async () => void left++}
	oncancel={() => {}}
/>

<style>
	.screen {
		margin: 0 calc(-1 * var(--enc-space-md)) var(--enc-space-lg);
		padding-inline: var(--enc-space-base);
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		min-height: var(--enc-size-row);
		border-bottom: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.more,
	.leave {
		appearance: none;
		min-width: var(--enc-size-tap);
		min-height: var(--enc-size-tap);
		display: grid;
		place-items: center;
		border: 0;
		background: transparent;
		color: var(--enc-color-text-primary);
		font: inherit;
		cursor: pointer;
	}
	.more :global(svg) {
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
	}
	.leave {
		color: var(--enc-color-status-error-text);
		font-weight: var(--enc-font-weight-semibold);
	}
</style>
