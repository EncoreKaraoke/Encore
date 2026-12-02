<!-- BEHIND THE LYRICS (proposal 31): what the TV shows while someone sings, as a page of the room scope. Labels only;
	Song colours' shape and "Or one colour" sit under it, shown only while it is the choice. docs/FRONTEND.md#behind-the-lyrics -->
<script lang="ts">
	import SettingsScope from '$lib/ui/SettingsScope.svelte';
	import SelectField from '$lib/ui/SelectField.svelte';
	import FieldSlider from '$lib/ui/FieldSlider.svelte';
	import * as Field from '$lib/components/ui/field';
	import { SETTINGS_SCOPES, type SettingsScope as SettingsScopeInfo } from '$lib/settings-scopes';
	import { createSettingsWrites } from '$lib/settings-writes.svelte';
	import { BACKDROP_CHOICES, SONG_COLOUR_SOURCES, backdropChoice } from '$lib/backdrop-choices';
	import { TV_VISUALIZERS, type EffectiveSettings, type TvBackgroundStyle, type TvVisualizerId } from '$lib/contract';

	let { data }: { data: { settings: EffectiveSettings; locked: { hostLink: string } | null } } = $props();

	const scope: SettingsScopeInfo = { ...SETTINGS_SCOPES.room, label: 'Behind the lyrics', href: '/settings/behind' };
	const writes = createSettingsWrites(() => data.settings);
	const { onroom, liveRoom } = writes;
	const settings = $derived(writes.settings);
	const style = $derived(settings.room.tvBackgroundStyle);
	const choice = $derived(backdropChoice(style).id);

	// A fixed colour already IS Song colours, so tapping it again keeps that colour rather than resetting it.
	const choose = (id: TvBackgroundStyle) => id !== choice && onroom({ tvBackgroundStyle: id });
</script>

<SettingsScope
	scope={scope}
	back={{ href: '/settings', label: 'Back to the party' }}
	failed={writes.failed}
	locked={data.locked}
>
	<section class="settings-section" aria-label="Behind the lyrics">
		<div class="choices" role="group" aria-label="Behind the lyrics" id="tv-background">
			{#each BACKDROP_CHOICES as c (c.id)}
				<button
					type="button"
					aria-pressed={c.id === choice}
					class={['choice', { on: c.id === choice }]}
					onclick={() => choose(c.id)}
				>
					<span class={['swatch-lg', c.id]} aria-hidden="true"></span>{c.label}
				</button>
			{/each}
		</div>
		<div class="rows">
			{#if choice === 'song'}
				<div class="pick">
					<SelectField
						id="tv-colours"
						label="Colours"
						value={style}
						options={SONG_COLOUR_SOURCES}
						pick={(v) => onroom({ tvBackgroundStyle: v as TvBackgroundStyle })}
					/>
				</div>
			{/if}
			{#if style === 'song'}
				<div class="pick">
					<SelectField
						id="tv-visualizer"
						label="Shape"
						value={settings.room.tvVisualizer}
						options={TV_VISUALIZERS}
						pick={(v) => onroom({ tvVisualizer: v as TvVisualizerId })}
					/>
				</div>
			{/if}
			{#if style === 'solid'}
				<div class="stack">
					<!-- Swatch and input both render the STORED string, so the phone cannot promise a colour the TV renders
						differently. It arrives as a custom property, never interpolated into `background:`. -->
					<Field.Label data-inline for="tv-background-color">
						Colour
						<span class="swatch" style="--swatch:{settings.room.tvBackgroundColor}" aria-hidden="true"></span>
					</Field.Label>
					<!-- The native picker fires `input` continuously, so the swatch tracks live while only `change` writes. -->
					<input
						id="tv-background-color"
						class="colour"
						type="color"
						value={settings.room.tvBackgroundColor}
						oninput={(e) => liveRoom('tvBackgroundColor', e.currentTarget.value)}
						onchange={(e) => onroom({ tvBackgroundColor: e.currentTarget.value })}
					/>
				</div>
				<div class="stack">
					<Field.Label for="tv-background-dim">
						<span>Darken</span><span class="value">{Math.round(settings.room.tvBackgroundDim * 100)}%</span>
					</Field.Label>
					<!-- A lightness control on the stage colour, stored 0..1, spanning the full range the server clamp accepts. -->
					<FieldSlider
						id="tv-background-dim"
						label="Darken the stage"
						type="single"
						min={0}
						max={100}
						step={1}
						value={Math.round(settings.room.tvBackgroundDim * 100)}
						onValueChange={(v) => liveRoom('tvBackgroundDim', v / 100)}
						onValueCommit={(v) => onroom({ tvBackgroundDim: v / 100 })}
					/>
				</div>
			{/if}
		</div>
	</section>
</SettingsScope>

<style>
	.choices {
		display: grid;
		gap: var(--space-2xs);
		margin-bottom: var(--space-md);
	}
	/* A row: its swatch, its name. The chosen one is the page's one lit surface. */
	.choice {
		display: flex;
		align-items: center;
		gap: var(--space-md);
		min-height: var(--tap);
		padding: var(--space-sm);
		border: 0;
		border-radius: var(--round-spot);
		background: none;
		color: var(--role-ink);
		font: inherit;
		font-size: var(--type-title);
		font-weight: 650;
		text-align: start;
		cursor: pointer;
	}
	.on {
		background: var(--spot);
		color: var(--on-spot);
	}
	.swatch-lg {
		flex: none;
		width: 2.75rem;
		height: 2.75rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--role-rule);
	}
	.off {
		background: #000;
	}
	/* The stage tier's hues, as Song colours draws them: dark, soft, never brighter than the words. */
	.song {
		background:
			radial-gradient(circle at 30% 30%, #3b2a52, transparent 70%),
			radial-gradient(circle at 75% 75%, #173a3a, transparent 70%), #101626;
	}
</style>
