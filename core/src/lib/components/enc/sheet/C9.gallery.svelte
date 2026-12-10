<!-- C9 in the A-03 gallery (DS-25): every sheet size, the 11 S-06 confirms plus working and failed, and each toast
  kind. A modal cannot sit inline, so each state has a trigger; `?c9=<state>` opens one on load for the tests. -->
<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'C9', title: 'Sheet, Confirm, Toast', surfaces: ['app'] };
</script>

<script lang="ts">
	import { onMount, type Component } from 'svelte';
	import { page } from '$app/state';
	import { Button } from '$lib/components/ui/button';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Close from '$lib/components/enc/icons/Close.svelte';
	import User from '$lib/components/enc/icons/User.svelte';
	import Skip from '$lib/components/enc/icons/Skip.svelte';
	import Moon from '$lib/components/enc/icons/Moon.svelte';
	import Mic from '$lib/components/enc/icons/Mic.svelte';
	import { t } from '$lib/copy';
	import ResponsiveSheet from './ResponsiveSheet.svelte';
	import Confirm from './Confirm.svelte';
	import EncToaster from '../toast/EncToaster.svelte';
	import { setUndoSender, toast } from '../toast/toast';
	import { party } from '$lib/party/store.svelte';

	// Fixture data, not copy: a song, two people and a playlist from the demo night.
	const SONG = 'Valerie';
	const NAME = 'Priya';
	const LONG = 'Anne-Marie Kowalczyk';
	const LIST = 'Road trip';
	const CRATE = '90s bangers';

	type Sheet = { title: string; size?: 'auto' | 'half' | 'tall'; lead?: boolean; footer?: boolean; subtitle?: string };
	const sheets: Record<string, Sheet> = {
		'sheet-auto': { title: t.line.sheetLabel(SONG) },
		'sheet-half': { title: t.line.sheetLabel(SONG), size: 'half', footer: true },
		'sheet-tall': { title: t.line.sheetLabel(SONG), size: 'tall', footer: true, subtitle: t.line.sheetOwn },
		'sheet-lead': { title: t.line.sheetLabel(SONG), lead: true },
		'sheet-long': { title: t.line.rmPersonTitle(LONG) }
	};

	type C = { title: string; body: string; yes: string; icon: Component; alt?: boolean };
	const c = t.confirm;
	const confirms: Record<string, C> = {
		leave: { ...c.leave, icon: Close },
		logout: { ...c.logout, icon: User },
		delhist: { ...c.delhist, icon: Close },
		delpl: {
			title: t.playlist.delete.title(LIST),
			body: t.playlist.delete.body,
			yes: t.playlist.delete.yes,
			icon: Close
		},
		endsong: { ...c.endSong, icon: Skip },
		endnight: { title: c.endNight.title, body: c.endNight.body(2), yes: c.endNight.yes, icon: Moon, alt: true },
		delcrate: { title: c.delCrate.title(CRATE), body: c.delCrate.body, yes: c.delCrate.yes, icon: Close },
		rmperson: {
			title: t.line.rmPersonTitle(NAME),
			body: t.line.rmPersonBody(NAME),
			yes: t.line.rmPersonYes,
			icon: Close
		},
		rmguest: { title: t.line.rmPersonTitle(NAME), body: c.rmGuest.body(NAME), yes: t.line.rmPersonYes, icon: Close },
		signout: { ...t.you.account.signOutConfirm, icon: User },
		stophost: { ...c.stopHost, icon: Close }
	};

	const never = () => new Promise<void>(() => {});
	const done = () => new Promise<void>((r) => setTimeout(r, 300));
	const fails = () => Promise.reject(new Error('500'));
	const lockedReject = () => Promise.reject({ ok: false, code: 'locked' });
	// S-06 §5: offline, and the C-24 the confirm hands a locked action to (a marker here; C-24 is the screens').
	let offline = $state(false);
	let lockedShown = $state(false);
	let opCount = $state(0);

	const toasts: Record<string, () => void> = {
		'toast-info': () => toast.info(t.toast.ready),
		'toast-undo': () => toast.undo(t.toast.mineRemoved(SONG), { kind: 'playlist', id: 'pl-road', undo: 'u1' }),
		'toast-tv': () => toast.undo(t.toast.skipped(NAME, SONG), { kind: 'host', undo: 'u2' }, { tv: t.toast.endNight }),
		'toast-action': () => toast.action(t.toast.add.dup, { label: t.toast.seeLine, onaction: () => {} }),
		'toast-fail': () => toast.fail(t.state.couldntSave, { onretry: () => {} }),
		'toast-late': () => toast.undo(t.toast.lineMoved, { kind: 'night', undo: 'u3' }),
		'toast-throws': () => toast.undo(t.toast.mineRemoved(SONG), { kind: 'crate', id: 'cr1', undo: 'u4' })
	};

	let open = $state<string | null>(null);
	let confirmOp = $state<() => Promise<void>>(done);

	function openConfirm(id: string, op: () => Promise<void> = done, off = false): void {
		confirmOp = () => (opCount++, op());
		offline = off;
		lockedShown = false;
		open = id;
	}
	const states: Record<string, () => void> = {
		...Object.fromEntries(Object.keys(sheets).map((k) => [k, () => (open = k)])),
		...Object.fromEntries(Object.keys(confirms).map((k) => [`confirm-${k}`, () => openConfirm(k)])),
		'confirm-working': () => openConfirm('leave', never),
		'confirm-failed': () => openConfirm('leave', fails),
		'confirm-offline': () => openConfirm('endnight', done, true),
		'confirm-locked': () => openConfirm('endnight', lockedReject),
		...toasts
	};

	onMount(() => {
		// The gallery has no socket; its toasts' Undos are shown as they are online (S-05 §6 disables them otherwise).
		const was = party.connection;
		party.connection = 'online';
		// The night's Undo is past its minute (too late); the crate's send fails (throws). The rest undo after a beat.
		setUndoSender(async (op) => {
			await done();
			if (op.kind === 'crate') throw new Error('network');
			return op.kind === 'night' ? { ok: false, why: t.toast.why.songChanged } : { ok: true };
		});
		const want = page.url.searchParams.get('c9');
		if (want && states[want]) states[want]();
		return () => (setUndoSender(null), (party.connection = was));
	});
</script>

<EncToaster />

<div class="c9" data-c9>
	{#each Object.entries(states) as [id, go] (id)}
		<Button variant="secondary" size="tap" onclick={go} data-open={id}>{id}</Button>
	{/each}
</div>

{#each Object.entries(sheets) as [id, s] (id)}
	<ResponsiveSheet
		open={open === id}
		title={s.title}
		subtitle={s.subtitle}
		size={s.size}
		onclose={() => (open = null)}
		data-c9-state={id}
	>
		{#snippet lead()}
			{#if s.lead}
				<Button variant="quiet" size="icon" aria-label={t.line.sheetBack}><Back aria-hidden="true" /></Button>
			{/if}
		{/snippet}
		<p>{t.line.sheetOwn}</p>
		{#snippet footer()}
			{#if s.footer}
				<p>{t.line.sheetPlace(3)}</p>
				<Button block>{t.line.sheetPlayNext}</Button>
			{/if}
		{/snippet}
	</ResponsiveSheet>
{/each}

{#each Object.entries(confirms) as [id, k] (id)}
	<Confirm
		open={open === id}
		title={k.title}
		body={k.body}
		confirmLabel={k.yes}
		icon={k.icon}
		alt={k.alt ? { label: c.endNight.alt, icon: Mic, onselect: confirmOp } : undefined}
		onconfirm={confirmOp}
		oncancel={() => (open = null)}
		offline={offline}
		onlocked={() => (lockedShown = true)}
	/>
{/each}
{#if lockedShown}<span data-c24-opened hidden></span>{/if}
<output data-ops hidden>{opCount}</output>

<style>
	.c9 {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-sm);
	}
</style>
