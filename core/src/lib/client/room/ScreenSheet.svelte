<!-- C-08's one-screen sheet (§3, §6) over Screens, at its shallow `/room/screens/[screenId]`: the Name field (Enter
  or Save name saves and closes), What it shows (saves on change), then the main TV's note or Remove this screen. A
  screen that is gone, or taken out meanwhile, turns the sheet into "That screen was removed". The page owns the
  requests; this only draws and asks. -->
<script lang="ts">
	import type { Screen } from '$lib/contract';
	import { t } from '$lib/copy';
	import { Button } from '$lib/components/ui/button';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Close from '$lib/components/enc/icons/Close.svelte';
	import { SCREEN_NAME_MAX, type ScreenShows } from '$lib/contract/screens';
	import { showsLabel } from './screens';

	interface Props {
		/** null: the screen is gone. */
		screen: Screen | null;
		/** Its name as the list shows it. */
		name: string;
		/** Why the controls are off (offline), or undefined. */
		disabledReason?: string;
		onrename: (name: string) => void;
		onshows: (v: ScreenShows) => Promise<void>;
		onremove: () => void;
		onclose: () => void;
	}
	let { screen, name, disabledReason, onrename, onshows, onremove, onclose }: Props = $props();

	const k = t.room.screen;
	// The field starts from the name as it is and is the sheet's own until Save.
	let typed = $state('');
	let seeded: string | null = null;
	$effect.pre(() => {
		const id = screen?.id ?? null;
		if (id !== seeded) {
			seeded = id;
			typed = screen?.name ?? '';
		}
	});
	const helpFor = (v: ScreenShows) => (v === 'board' ? k.boardHelp : v === 'words' ? k.wordsHelp : k.allHelp);
</script>

<ResponsiveSheet
	open={true}
	title={screen ? name : k.goneTitle}
	subtitle={screen ? showsLabel(screen.shows) : undefined}
	size="auto"
	data-ui="enc"
	data-region="screen-sheet"
	onclose={onclose}
>
	{#if screen}
		<div class="body">
			<form
				id="screen-form"
				class="form"
				novalidate
				onsubmit={(e) => {
					e.preventDefault();
					onrename(typed.trim());
				}}
			>
				<div class="field">
					<label for="screen-name">{k.name}</label>
					<input
						id="screen-name"
						bind:value={typed}
						maxlength={SCREEN_NAME_MAX}
						autocomplete="off"
						enterkeyhint="done"
						aria-describedby="screen-name-help"
						disabled={!!disabledReason}
					/>
					<p id="screen-name-help" class="help">{k.nameHelp}</p>
				</div>
			</form>
			<div class="card">
				{#if screen.main}
					<!-- D-41: the seat's screen shows everything (`409 stale` otherwise), so the TV's row only says so. -->
					<SettingsRow label={k.shows} helper={k.allHelp} control={{ kind: 'info', value: k.all }} />
				{:else}
					<SettingsRow
						label={k.shows}
						helper={helpFor(screen.shows)}
						disabledReason={disabledReason}
						control={{
							kind: 'segmented',
							value: screen.shows,
							options: [
								{ value: 'all', label: k.all },
								{ value: 'board', label: k.board },
								{ value: 'words', label: k.words }
							],
							onchange: (v) => onshows(v as ScreenShows)
						}}
					/>
				{/if}
			</div>
			{#if screen.main}
				<p class="note" data-region="main-note">{k.mainNote}</p>
			{:else}
				<!-- The prototype's `btn-quiet danger`: the error edge on no fill. -->
				<Button
					variant="danger"
					size="action"
					class="bg-transparent"
					block
					disabled={!!disabledReason}
					disabledReason={disabledReason}
					onclick={onremove}><Close aria-hidden="true" />{k.remove}</Button
				>
			{/if}
		</div>
	{:else}
		<p class="gone" data-region="screen-gone">{k.goneBody}</p>
	{/if}
	{#snippet footer()}
		{#if screen}
			<Button
				type="submit"
				form="screen-form"
				variant="primary"
				size="action"
				block
				disabled={!!disabledReason}
				disabledReason={disabledReason}><Check aria-hidden="true" />{k.save}</Button
			>
		{:else}
			<!-- The prototype's `btn-ghost`: going back is no step forward. -->
			<Button variant="secondary" size="action" block onclick={onclose}>{k.goneBack}</Button>
		{/if}
	{/snippet}
</ResponsiveSheet>

<style>
	.body {
		display: grid;
		gap: var(--enc-space-base);
	}
	.form,
	.field {
		display: grid;
		gap: var(--enc-space-xs);
	}
	label {
		font-weight: var(--enc-font-weight-bold);
		color: var(--enc-color-text-primary);
	}
	/* C5: ≥ 16 px so iOS doesn't zoom, the focus edge and halo. */
	input {
		box-sizing: border-box;
		width: 100%;
		min-height: var(--enc-size-action);
		padding-inline: var(--enc-space-base);
		border: var(--enc-border-line) solid var(--enc-color-border-control);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-primary);
		font: inherit;
		font-size: var(--enc-font-size-phone-title);
		font-weight: var(--enc-font-weight-semibold);
	}
	input:focus-visible {
		outline: var(--enc-border-tube-pressed) solid var(--enc-color-accent-focus-halo);
		border-color: var(--enc-color-accent-focus);
	}
	.help,
	.note {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	/* A removed screen's line is body text, as the prototype's. */
	.gone {
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
	.card {
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
	}
</style>
