<!-- BEHIND THE LYRICS (proposal 31): what the TV shows while someone sings, as a page of the room scope. shim:
	legacy-adapter: D-44's three `tvBehind` choices until C-05 replaces it. docs/FRONTEND.md#behind-the-lyrics -->
<script lang="ts">
	import SettingsScope from '$lib/ui/SettingsScope.svelte';
	import { SETTINGS_SCOPES, type SettingsScope as SettingsScopeInfo } from '$lib/settings-scopes';
	import { createSettingsWrites } from '$lib/settings-writes.svelte';
	import { BEHIND_CHOICES } from '$lib/backdrop-choices';
	import type { EffectiveSettings } from '$lib/contract';

	let { data }: { data: { settings: EffectiveSettings } } = $props();

	const scope: SettingsScopeInfo = { ...SETTINGS_SCOPES.room, label: 'Behind the lyrics', href: '/settings/behind' };
	const writes = createSettingsWrites(() => data.settings);
	const { onroom } = writes;
	const choice = $derived(writes.settings.room.tvBehind);
</script>

<SettingsScope scope={scope} back={{ href: '/settings', label: 'Back to the party' }} failed={writes.failed}>
	<section class="settings-section" aria-label="Behind the lyrics">
		<div class="choices" role="group" aria-label="Behind the lyrics" id="tv-behind">
			{#each BEHIND_CHOICES as c (c.id)}
				<button
					type="button"
					aria-pressed={c.id === choice}
					class={['choice', { on: c.id === choice }]}
					onclick={() => c.id !== choice && onroom({ tvBehind: c.id })}
				>
					<span class={['swatch-lg', c.id]} aria-hidden="true"></span>{c.label}
				</button>
			{/each}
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
	/* As the old TV draws each (legacyBackdrop): Black, the stage colour, Song colours. */
	.beat {
		background: #000;
	}
	.one {
		background: #001d31;
	}
	.viz {
		background:
			radial-gradient(circle at 30% 30%, #3b2a52, transparent 70%),
			radial-gradient(circle at 75% 75%, #173a3a, transparent 70%), #101626;
	}
</style>
