<!-- C-02 Turns (/room/turns): the room's party rules, each a C13 row that saves on change (C-SET-01): who can skip a
  song, songs per guest, Up for grabs and the Now singing card's hold (#3542), and how long a quiet phone has before
  its turn moves later (also when a quiet host's locks lift, D-02). In RoomShell with the `settings` control, so a locked page shows C-24's plate with every
  control off, and offline the shell's fieldset turns them off too; nothing is queued. See
  docs/FRONTEND.md#c-02-turns. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { api } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import type { RoomSettings } from '$lib/contract';
	import type { RoomSettingsPatch } from '$lib/contract/settings';
	import RoomShell from '$lib/client/room/RoomShell.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import { graceOptions, handoffOptions } from '$lib/client/room/turns';

	const k = t.room.turns;
	const settings = $derived(party.room?.settings ?? null);

	/** One field per change; a refusal throws, so the row rolls back and says Couldn't save (C-SET-01). */
	async function save(patch: RoomSettingsPatch): Promise<void> {
		const res = await api.put('/api/room/settings', { patch });
		if (!res.ok) throw res;
	}
</script>

<RoomShell title={k.title} back="/room" control="settings" lockWhat={k.title.toLowerCase()} screen="C-02">
	{#if settings}
		<section class="rows" data-region="turns">
			<SettingsGroup title={k.group.skipping}>
				<SettingsRow
					label={k.skip.label}
					helper={settings.whoCanSkip === 'singer' ? k.skip.hintSinger : k.skip.hintAll}
					control={{
						kind: 'segmented',
						value: settings.whoCanSkip,
						options: [
							{ value: 'everyone', label: t.room.areas.skipAnyone },
							{ value: 'singer', label: t.room.areas.skipSinger }
						],
						onchange: (v) => save({ whoCanSkip: v as RoomSettings['whoCanSkip'] })
					}}
				/>
			</SettingsGroup>
			<SettingsGroup title={k.group.fair}>
				<SettingsRow
					label={k.limit.label}
					helper={k.limit.hint}
					control={{
						kind: 'segmented',
						value: String(settings.songsPerGuest ?? 'none'),
						options: [
							{ value: '3', label: '3' },
							{ value: '5', label: '5' },
							{ value: 'none', label: k.limit.none }
						],
						onchange: (v) => save({ songsPerGuest: v === 'none' ? null : (Number(v) as 3 | 5) })
					}}
				/>
			</SettingsGroup>
			<div data-region="turns-between">
				<SettingsGroup title={k.group.between}>
					<SettingsRow
						label={k.grabs.label}
						helper={k.grabs.hint}
						control={{ kind: 'toggle', checked: settings.upForGrabs, onchange: (v) => save({ upForGrabs: v }) }}
					/>
					<SettingsRow
						label={k.handoff.label}
						helper={k.handoff.hint}
						control={{
							kind: 'segmented',
							value: String(settings.handoffMs),
							options: handoffOptions(settings.handoffMs).map((ms) => ({
								value: String(ms),
								label: ms ? k.handoff.sec(ms) : k.handoff.off
							})),
							onchange: (v) => save({ handoffMs: Number(v) })
						}}
					/>
				</SettingsGroup>
			</div>
			<SettingsGroup title={k.group.quiet}>
				<SettingsRow
					label={k.grace.label}
					helper={k.grace.hint}
					control={{
						kind: 'segmented',
						value: String(settings.presenceGraceMinutes),
						options: graceOptions(settings.presenceGraceMinutes).map((m) => ({
							value: String(m),
							label: k.grace.min(m)
						})),
						onchange: (v) => save({ presenceGraceMinutes: Number(v) })
					}}
				/>
			</SettingsGroup>
		</section>
	{/if}
</RoomShell>

<style>
	.rows {
		display: grid;
		gap: var(--enc-space-lg);
	}
</style>
