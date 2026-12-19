<!-- C-07 Night phases (/room/phases): since when and what's next (the pressed card names the phase), whether phases
  switch on their own or only when you choose, a phase to pick now, and the two phase times. In RoomShell with the
  `phases` control: locked, C-24's plate with every control off; offline the shell's fieldset turns them off and
  nothing is queued. A pick is `PUT /api/room/phase { phase, mode: 'manual' }` (D-22): pressed at once, the TV and the
  page's colours change when the server switches, never mid-song, and the toast's Undo puts back the phase and mode
  it replaced. See docs/FRONTEND.md#c-07-night-phases. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import DotLine from '$lib/components/enc/DotLine.svelte';
	import { SEP } from '$lib/copy/sep';
	import { api } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import type { Phase, PhaseState } from '$lib/party/phone-view';
	import RoomShell from '$lib/client/room/RoomShell.svelte';
	import PhasePicker from '$lib/client/room/PhasePicker.svelte';
	import { hm, LATE_MAX_STEP, lateMinStep, PEAK_STEPS, peakPatch } from '$lib/client/room/phases';
	import { sinceTime } from '$lib/client/host/take-host';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import { Button } from '$lib/components/ui/button';
	import { toast } from '$lib/components/enc/toast/toast';
	import Clock from '$lib/components/enc/icons/Clock.svelte';

	const k = t.room.phases;
	const room = $derived(party.room);
	const settings = $derived(room?.settings ?? null);
	const auto = $derived(room?.phaseMode !== 'manual');
	const name = (p: Phase) => t.room.areas.phase(p);
	const myName = $derived(party.me ? (party.people.get(party.me.singerId)?.firstName ?? '') : '');
	const hostName = $derived(
		room?.host ? (party.people.get(room.host.by.singerId)?.firstName ?? t.singer.host) : t.singer.host
	);

	// A pick turns auto off (D-22), so a pending phase under auto is auto's own H-08 prompt, which leaves this page
	// unchanged (§5), not anyone's pick (#4937). shortcut: a pick held for the song's end, then Auto turned back on,
	// shows the current phase until it switches; the room carries no "who asked" to tell them apart.
	const held = $derived(auto ? undefined : room?.phasePending?.to);
	// The picked phase shows pressed at once and stays until the room has it, live or waiting for the song's end.
	let picked = $state<Phase | null>(null);
	$effect(() => {
		if (picked && (room?.phase === picked || held === picked)) picked = null;
	});
	const pressed = $derived(picked ?? held ?? room?.phase ?? 'warmup');
	const waiting = $derived(!!room && pressed !== room.phase);

	const since = $derived(room ? sinceTime(room.phaseSince) : '');
	const next = $derived.by(() => {
		if (!room || !settings) return '';
		if (!auto) return k.stays;
		if (room.phase === 'warmup') return k.nextPeak(hm(settings.phasePeakAt));
		if (room.phase === 'peak') return k.nextLate(hm(settings.phaseLateAt));
		return k.lastOne;
	});

	const putPhase = (body: { phase?: Phase; mode?: 'auto' | 'manual'; lastCall?: boolean }) =>
		api.put<PhaseState>('/api/room/phase', body);
	const refused = (res: { code: string }) =>
		toast.fail(res.code === 'locked' ? t.errors.locked(hostName) : t.state.couldntSave);

	/** The mode row: a refusal throws, so the row rolls back and says Couldn't save (C-SET-01). */
	async function setMode(mode: 'auto' | 'manual'): Promise<void> {
		const res = await putPhase({ mode });
		if (!res.ok) throw res;
		const durationMs = 3_000;
		if (mode === 'auto') toast.info(k.toastAuto, { durationMs });
		else toast.info(k.toastManual(name(room?.phase ?? 'warmup')), { durationMs });
	}
	async function autoBack(): Promise<void> {
		await setMode('auto').catch(refused);
	}

	async function pick(p: Phase): Promise<void> {
		if (!room || (p === pressed && !auto)) return;
		const was = { phase: room.phase, auto };
		picked = p;
		const res = await putPhase({ phase: p, mode: 'manual' });
		if (!res.ok) {
			picked = null;
			return refused(res);
		}
		// Held for the song's end (D-22): the lights haven't changed yet, and the TV says nothing until they do.
		const later = res.data.pending?.to === p;
		toast.undo(
			later ? k.toastPickedLater(k.voice[p]) : k.toastPicked(k.voice[p]),
			{ kind: 'local', run: () => void undo(was) },
			later ? {} : { tv: t.notice.phase({ by: myName, what: p }) }
		);
	}

	/** DL-BLD-104: Last call, a row's switch; a refusal throws so the row rolls back, and Undo puts the old value back. */
	async function setLastCall(on: boolean): Promise<void> {
		const res = await putPhase({ lastCall: on });
		if (!res.ok) throw res;
		toast.undo(on ? k.toastLastCallOn : k.toastLastCallOff, {
			kind: 'local',
			run: () => void putPhase({ lastCall: !on }).then((r) => r.ok || refused(r))
		});
	}
	/** D-22: Undo is the inverse PUT, the phase it replaced, then auto again when it was on. */
	async function undo(was: { phase: Phase; auto: boolean }): Promise<void> {
		const back = await putPhase({ phase: was.phase });
		const mode = back.ok && was.auto ? await putPhase({ mode: 'auto' }) : back;
		if (!mode.ok) toast.fail(mode.code === 'stale' ? t.errors.undo_expired : t.state.couldntSave);
	}

	/** The time rows: one field (two when late night has to move along), a refusal rolls the row back. */
	async function saveTimes(patch: { phasePeakAt?: number; phaseLateAt?: number }): Promise<void> {
		const res = await api.put('/api/room/settings', { patch });
		if (!res.ok) throw res;
	}
</script>

<RoomShell title={t.host.control.phases.label} back="/room" control="phases" screen="C-07">
	{#if room && settings}
		<section class="now" data-region="phase-now" aria-labelledby="c07-now">
			<!-- The pressed card names the phase, so Right now is read, not shown, until a pick waits for the song's end
			  and the two differ (D-22). -->
			<div class={waiting ? 'cur' : 'vh'} data-now={waiting ? 'shown' : 'read'}>
				<p id="c07-now">{k.now}</p>
				<p class="sign" data-t={name(room.phase)}>{name(room.phase)}</p>
			</div>
			<!-- No phase start: no "Since …", only what's next, capitalised as it then starts the line (#3024). -->
			<p class="line">
				<DotLine text={since ? `${k.since(since)}${SEP}${next}` : next.charAt(0).toUpperCase() + next.slice(1)} />
			</p>
		</section>

		<SettingsGroup>
			<SettingsRow
				label={k.mode}
				control={{
					kind: 'segmented',
					value: room.phaseMode,
					options: [
						{ value: 'auto', label: k.auto },
						{ value: 'manual', label: k.manual }
					],
					onchange: (v) => setMode(v as 'auto' | 'manual')
				}}
			/>
		</SettingsGroup>
		{#if !auto}
			<div class="paused" data-region="auto-paused">
				<Clock aria-hidden="true" />
				<p><b>{k.pausedLead}</b>{k.pausedBody(name(room.phase))}</p>
				<Button variant="quiet" size="tap" onclick={autoBack}>{k.autoBack}</Button>
			</div>
		{/if}

		<section class="pick" data-region="phase-pick">
			<div class="head">
				<h3 id="c07-pick">{k.pickHead}</h3>
			</div>
			<PhasePicker labelledby="c07-pick" value={pressed} onchange={(p) => void pick(p)} />
		</section>

		<SettingsGroup>
			<SettingsRow label={k.lastCall} control={{ kind: 'toggle', checked: room.lastCall, onchange: setLastCall }} />
		</SettingsGroup>

		<section class="times" data-region="phase-times">
			<div class="head">
				<h3>{k.timesHead}</h3>
				{#if !auto}<span>{k.timesManual}</span>{/if}
			</div>
			<SettingsGroup>
				<SettingsRow
					label={k.peakFrom}
					control={{
						kind: 'stepper',
						value: Math.round(settings.phasePeakAt / 30),
						min: PEAK_STEPS.min,
						max: PEAK_STEPS.max,
						format: (n) => hm(n * 30),
						decLabel: k.earlier(k.peakFrom),
						incLabel: k.later(k.peakFrom),
						onchange: (n) => saveTimes(peakPatch(n * 30, settings.phaseLateAt))
					}}
				/>
				<SettingsRow
					label={k.lateFrom}
					control={{
						kind: 'stepper',
						value: Math.round(settings.phaseLateAt / 30),
						min: lateMinStep(settings.phasePeakAt),
						max: LATE_MAX_STEP,
						format: (n) => hm(n * 30),
						decLabel: k.earlier(k.lateFrom),
						incLabel: k.later(k.lateFrom),
						onchange: (n) => saveTimes({ phaseLateAt: n * 30 })
					}}
				/>
			</SettingsGroup>
		</section>
	{/if}
</RoomShell>

<style>
	.now {
		display: grid;
		gap: var(--enc-space-3xs);
		padding: var(--enc-space-lg);
		border: var(--enc-border-line) solid var(--enc-phase-accent);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-sunken);
	}
	/* "Right now" is body text, as the prototype's `.phnow .lab2` (its small-label rule is the QR plate's only). */
	.now p {
		margin: 0;
	}
	.cur {
		display: grid;
		gap: var(--enc-space-3xs);
	}
	/* The phase as a neon sign word: the sign face, black, with the glow behind it from its own copy (DS glow rules). */
	/* As the prototype's .neon: the word in the primary ink, the phase's colour only in its glow. */
	.sign {
		position: relative;
		isolation: isolate;
		justify-self: start;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-black);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-display);
		line-height: var(--enc-font-line-height-tight);
		color: var(--enc-color-text-primary);
	}
	.sign::before {
		content: attr(data-t);
		position: absolute;
		inset: 0;
		z-index: -1;
		color: var(--enc-phase-accent);
		filter: blur(var(--enc-glow-blur-text));
		opacity: calc(var(--enc-glow-opacity-text) * var(--enc-phase-glow-strength));
	}
	.line {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.paused {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-sm);
		padding: var(--enc-space-md);
		border: var(--enc-border-line) dashed var(--enc-color-status-warn-fg);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-status-warn-plate);
	}
	.paused :global(svg) {
		flex: none;
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		color: var(--enc-color-status-warn-fg);
	}
	.paused p {
		flex: 1 1 12em;
		margin: 0;
	}
	.pick,
	.times {
		display: grid;
		gap: var(--enc-space-sm);
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--enc-space-xs);
	}
	h3 {
		margin: 0;
		font-size: var(--enc-font-size-phone-title);
	}
	.head span {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
</style>
