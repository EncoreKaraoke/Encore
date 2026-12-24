<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'NGF-004', title: 'Popover menu and alert', surfaces: ['app'] };
</script>

<script lang="ts">
	// ENC-NGF-004: rows whose ⋯ opens the anchored menu (the last ones sit low, so it opens above them), and Leave the
	// room as the centred destructive alert. Song names are sample data.
	import { t } from '$lib/copy';
	import Confirm from '../sheet/Confirm.svelte';
	import More from '../icons/More.svelte';
	import EncPopover from './EncPopover.svelte';

	const SONGS = ['Waterloo', 'Mamma Mia', 'Dancing Queen', 'Take a Chance on Me', 'Fernando', 'Chiquitita'];
	let openFor = $state<string | null>(null);
	let anchor = $state<HTMLElement | null>(null);
	let leaving = $state(false);

	function toggle(e: MouseEvent, title: string): void {
		anchor = e.currentTarget as HTMLElement;
		openFor = openFor === title ? null : title;
	}
	const close = () => (openFor = null);
</script>

<div data-state="popover">
	{#each SONGS as title (title)}
		<div class="row">
			<span>{title}</span>
			<button
				type="button"
				class="more"
				aria-label={t.song.more(title)}
				aria-haspopup="menu"
				aria-expanded={openFor === title}
				onclick={(e) => toggle(e, title)}><More aria-hidden="true" /></button
			>
		</div>
	{/each}
	<EncPopover open={!!openFor} anchor={anchor} label={t.song.more(openFor ?? '')} onclose={close}>
		<button type="button" role="menuitem" onclick={close}>{t.line.menuMoveUp}</button>
		<button type="button" role="menuitem" onclick={close}>{t.line.menuMoveDown}</button>
		<button type="button" role="menuitem" aria-disabled="true">{t.line.menuLater}</button>
		<button type="button" role="menuitem" data-danger onclick={close}>{t.line.menuRemoveFromLine}</button>
	</EncPopover>
</div>
<div data-state="alert">
	<button type="button" class="leave" onclick={() => (leaving = true)}>{t.confirm.leave.yes}</button>
	<Confirm
		bind:open={leaving}
		alert
		title={t.confirm.leave.title}
		body={t.confirm.leave.body}
		confirmLabel={t.confirm.leave.yes}
		onconfirm={async () => {}}
		oncancel={() => {}}
	/>
</div>

<style>
	[data-state] {
		margin-bottom: var(--enc-space-lg);
	}
	.row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		min-height: var(--enc-size-action);
		border-bottom: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.more,
	.leave {
		appearance: none;
		min-width: var(--enc-size-tap);
		min-height: var(--enc-size-tap);
		border: 0;
		background: none;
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
	}
</style>
