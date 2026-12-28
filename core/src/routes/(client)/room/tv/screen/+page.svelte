<!-- C-06 TV look: on screen (/room/tv/screen): what the TV shows around the words, as five C13 rows that save on
  change (C-SET-01): Progress bar, Who sings next, Cheers on the TV, Join QR and Room code (D-44's `tvOnScreen`, a
  group a patch merges shallowly). A sticky TvPreview over the rows follows each change at once and holds it as the
  row does (SaveHold, per field). In RoomShell with the `settings` control:
  locked, C-24's plate with every control off; offline the shell's fieldset turns them off and nothing is queued.
  See docs/FRONTEND.md#c-06-tv-look-on-screen. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { SaveHold } from '$lib/components/enc/save-hold.svelte';
	import { api } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import type { TvOnScreenSettings } from '$lib/party/phone-view';
	import { showCode } from '$lib/components/enc/qr/qr';
	import RoomShell from '$lib/client/room/RoomShell.svelte';
	import TvPreview from '$lib/client/room/TvPreview.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import TvPills from '$lib/client/room/TvPills.svelte';
	import { slotColour } from '$lib/components/enc/singer/singer';

	type Field = keyof TvOnScreenSettings;

	const k = t.room.tvScreen;
	const settings = $derived(party.room?.settings ?? null);
	const room = $derived(settings?.tvOnScreen ?? null);

	// The preview: each field changed here shows at once and holds until the room's value catches up, someone else
	// changes it, or SaveHold's bound runs out, as its row does (#2718), so the picture and the rows end together.
	const held = <F extends Field>(f: F) => new SaveHold<TvOnScreenSettings[F] | undefined>(() => room?.[f]);
	const holds = {
		progress: held('progress'),
		next: held('next'),
		cheers: held('cheers'),
		qr: held('qr'),
		code: held('code')
	};
	const on = $derived(
		room
			? {
					progress: holds.progress.value ?? room.progress,
					next: holds.next.value ?? room.next,
					cheers: holds.cheers.value ?? room.cheers,
					qr: holds.qr.value ?? room.qr,
					code: holds.code.value ?? room.code
				}
			: null
	);

	/** One field per change; a refusal throws, so the row rolls back and says Couldn't save (C-SET-01). Only the
	 *  field's latest save settles its hold. */
	const latest: Partial<Record<Field, number>> = {};
	async function save<F extends Field>(field: F, value: TvOnScreenSettings[F]): Promise<void> {
		const hold = holds[field] as SaveHold<TvOnScreenSettings[F] | undefined>;
		const mine = (latest[field] = (latest[field] ?? 0) + 1);
		hold.begin(value);
		const res = await api.put('/api/room/settings', { patch: { tvOnScreen: { [field]: value } } });
		if (mine === latest[field]) hold.settle(res.ok);
		if (!res.ok) throw res;
	}

	const me = $derived(party.me ? party.personView(party.me.singerId) : null);
	const singer = $derived((party.now && party.personView(party.now.singer.singerId)) ?? me);
	const nextTurn = $derived(party.nextUp ? party.turns.get(party.nextUp.turnId) : undefined);
	const next = $derived((nextTurn && party.personView(nextTurn.singer.singerId)) ?? me);
	const code = $derived(showCode(party.room?.code ?? ''));
	// C-06 §3: the lyric picture at size Big with the one line (C-04's figure), the room's own letters.
	const lyr = $derived(settings ? { ...settings.tvLyrics, size: 'big' as const, lines: '0' as const } : null);
</script>

<!-- What C-06 shows around the words, over C-04's picture (TvPreview's `overlay`). -->
{#snippet pills()}
	{#if on && next}
		<TvPills
			next={on.next !== 'off'}
			cheers={on.cheers}
			qr={on.qr !== 'off'}
			code={on.code}
			progress={on.progress}
			person={next}
			shownCode={code}
			count={party.cheers.people}
		/>
	{/if}
{/snippet}

<RoomShell title={k.title} back="/room" control="settings" lockWhat={k.title} screen="C-06">
	{#if room && on && lyr}
		{#if singer}
			<div class="sticky" data-region="tv-preview" style:--sc={slotColour(singer.slot)}>
				<!-- As the prototype's C-06 picture: the first line, "Every light in the room" sung (23 of its 37 letters). -->
				<TvPreview lyr={lyr} singer={singer} overlay={pills} at={0} sung={23 / 37} />
			</div>
		{/if}
		<SettingsGroup title={k.duringHead}>
			<SettingsRow
				label={k.progress}
				control={{ kind: 'toggle', checked: room.progress, onchange: (v) => save('progress', v) }}
			/>
			<SettingsRow
				label={k.next}
				control={{
					kind: 'segmented',
					value: room.next,
					options: [
						{ value: 'end', label: k.nextEnd },
						{ value: 'always', label: k.always },
						{ value: 'off', label: k.off }
					],
					onchange: (v) => save('next', v as TvOnScreenSettings['next'])
				}}
			/>
			<SettingsRow
				label={k.cheersRow}
				control={{ kind: 'toggle', checked: room.cheers, onchange: (v) => save('cheers', v) }}
			/>
		</SettingsGroup>
		<SettingsGroup title={k.joinHead}>
			<SettingsRow
				label={k.qr}
				control={{
					kind: 'segmented',
					value: room.qr,
					options: [
						{ value: 'between', label: t.room.turns.group.between },
						{ value: 'always', label: k.always },
						{ value: 'off', label: k.off }
					],
					onchange: (v) => save('qr', v as TvOnScreenSettings['qr'])
				}}
			/>
			<SettingsRow
				label={t.join.code.label}
				helper={k.codeHelp(code)}
				control={{ kind: 'toggle', checked: room.code, onchange: (v) => save('code', v) }}
			/>
		</SettingsGroup>
	{/if}
</RoomShell>

<style>
	/* C-04 §3: the preview stays in view while the rows scroll under it. */
	.sticky {
		position: sticky;
		top: calc(var(--enc-space-xs) * -1);
		z-index: 3;
		padding-block: var(--enc-space-xs);
		background: var(--enc-phase-bg);
	}
</style>
