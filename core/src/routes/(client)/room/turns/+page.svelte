<!-- C-02 Turns (/room/turns): the room's party rules, each a C13 row that saves on change (C-SET-01): who can skip a
  song, Songs in queue, Up for grabs, and how long a quiet phone has before
  its turn moves later (also when a quiet host's locks lift, D-02), and how long the TV calls a singer with no Start
  (#5161). In RoomShell with the `settings` control, so a locked page shows C-24's plate with every
  control off, and offline the shell's fieldset turns them off too; nothing is queued. See
  docs/FRONTEND.md#c-02-turns. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { api } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import type { RoomSettings, RoomSettingsPatch } from '$lib/party/phone-view';
	import RoomShell from '$lib/client/room/RoomShell.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { graceOptions } from '$lib/client/room/turns';
	import { NO_LIMIT_STEP, queueFromStep, queueSteps } from '$lib/settings-limits';

	const k = t.room.turns;
	const settings = $derived(party.room?.settings ?? null);

	/** One field per change; a refusal throws, so the row rolls back and says Couldn't save (C-SET-01). */
	async function save(patch: RoomSettingsPatch): Promise<void> {
		const res = await api.put('/api/room/settings', { patch });
		if (!res.ok) throw res;
	}
</script>

<RoomShell title={k.title} back="/room" control="settings" lockWhat={k.title} screen="C-02">
	{#if settings}
		<section class="rows" data-region="turns">
			<!-- One card with no group headers over single controls; only the quiet phone's row keeps a helper (#3548). -->
			<SettingsGroup>
				<SettingsRow
					label={k.skip.label}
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
				<!-- NG-073 interim: Songs in queue's stepper, capped at the box's Processing at once (NG-071 (5)). -->
				<SettingsRow
					label={k.limit.label}
					helper={k.limit.hint}
					control={{
						kind: 'stepper',
						...queueSteps(settings.songsPerGuest, settings.processCap),
						format: (n) => (n === NO_LIMIT_STEP ? k.limit.none : String(n)),
						decLabel: k.limit.fewer,
						incLabel: k.limit.more,
						onchange: (v) => save({ songsPerGuest: queueFromStep(v) })
					}}
				/>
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
				<SettingsRow
					label={k.call.label}
					control={{
						kind: 'stepper',
						value: settings.callWaitSec,
						min: 0,
						max: 30,
						format: (n) => (n === 0 ? k.call.off : k.call.sec(n)),
						decLabel: k.call.shorter,
						incLabel: k.call.longer,
						onchange: (v) => save({ callWaitSec: v })
					}}
				/>
			</SettingsGroup>
			<div data-region="turns-between">
				<SettingsGroup title={k.group.between}>
					<SettingsRow
						label={k.grabs.label}
						control={{ kind: 'toggle', checked: settings.upForGrabs, onchange: (v) => save({ upForGrabs: v }) }}
					/>
				</SettingsGroup>
			</div>
		</section>
	{:else}
		<!-- C-02 §5: three row skeletons until the snapshot lands, as C-03's. -->
		<div class="skel" aria-hidden="true">
			{#each { length: 3 }, i (i)}<Skeleton variant="cover" />{/each}
		</div>
	{/if}
</RoomShell>

<style>
	.rows {
		display: grid;
		gap: var(--enc-space-lg);
	}
	.skel {
		display: grid;
		gap: var(--enc-space-sm);
	}
	.skel :global(*) {
		block-size: var(--enc-size-row);
	}
</style>
