<!-- C9 in the A-03 gallery (DS-25): every sheet size and head, its Loading and Error, the S-06 confirms plus working
  and failed, and each toast kind. (A confirm's bullets and footnote are admin-only copy, so AdminParts shows them.) A modal cannot sit inline, so each state has a trigger; `?c9=<state>` opens one on load for the tests. -->
<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'C9', title: 'Sheet, Confirm, Toast', surfaces: ['app'] };
</script>

<script lang="ts">
	import { onMount, type Component } from 'svelte';
	import { page } from '$app/state';
	import { Button } from '$lib/components/ui/button';
	import Close from '$lib/components/enc/icons/Close.svelte';
	import More from '$lib/components/enc/icons/More.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import SkeletonRows from '$lib/components/enc/loading/SkeletonRows.svelte';
	import User from '$lib/components/enc/icons/User.svelte';
	import Skip from '$lib/components/enc/icons/Skip.svelte';
	import Moon from '$lib/components/enc/icons/Moon.svelte';
	import Mic from '$lib/components/enc/icons/Mic.svelte';
	import { t } from '$lib/copy';
	import { TOAST_WORDS } from '$lib/copy/kit';
	import ResponsiveSheet from './ResponsiveSheet.svelte';
	import Confirm from './Confirm.svelte';
	import EncToaster from '../toast/EncToaster.svelte';
	import { setUndoSender, toast } from '../toast/toast';
	import { setRoomStatus } from '../room-status';

	// Fixture data, not copy: a song, two people and a playlist from the demo night.
	const SONG = 'Valerie';
	const NAME = 'Priya';
	const LONG = 'Anne-Marie Kowalczyk';
	const LIST = 'Road trip';
	const CRATE = '90s bangers';

	// Each head as a screen draws it: H-05's Room sheet with its ‹ and HOST tag, G-10's art (kept wide) with ⋯ More.
	type Body = 'text' | 'loading' | 'error';
	type Sheet = {
		title: string;
		size?: 'auto' | 'half' | 'tall';
		head?: 'back' | 'art';
		footer?: boolean;
		subtitle?: string;
		body?: Body;
	};
	const sheets: Record<string, Sheet> = {
		'sheet-auto': { title: t.line.sheetLabel(SONG) },
		'sheet-half': { title: t.line.sheetLabel(SONG), size: 'half', footer: true },
		'sheet-tall': { title: t.line.sheetLabel(SONG), size: 'tall', footer: true, subtitle: t.line.sheetOwn },
		'sheet-back': { title: t.room.sheet.title, subtitle: t.host.take.youTitle, head: 'back' },
		'sheet-art': { title: SONG, subtitle: t.song.sub('Amy Winehouse', 2006, '3:53'), size: 'half', head: 'art' },
		'sheet-long': { title: t.line.rmPersonTitle(LONG) },
		// C9's Loading (the head, then grey blocks) and Error (one line and Try again inside the sheet).
		'sheet-loading': { title: t.room.sheet.title, body: 'loading' },
		'sheet-error': { title: t.room.sheet.title, body: 'error' }
	};
	const art = { id: 'valerie', signColour: 'pink' } as const;

	type C = { title: string; body: string; yes: string; icon?: Component; alt?: boolean; danger?: boolean };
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
		endsong: { title: c.endSong.title, body: c.endSong.body(true), yes: c.endSong.yes, icon: Skip },
		endnight: { title: c.endNight.title, body: c.endNight.body(2), yes: c.endNight.yes, icon: Moon, alt: true },
		// Nobody waiting: no body, and no "End after this song" (S-06 §116).
		'endnight-empty': { title: c.endNight.title, body: c.endNight.body(0), yes: c.endNight.yes, icon: Moon },
		delcrate: { title: c.delCrate.title(CRATE), body: c.delCrate.body, yes: c.delCrate.yes, icon: Close },
		rmperson: {
			title: t.line.rmPersonTitle(NAME),
			body: t.line.rmPersonBody(NAME),
			yes: t.line.menuRemove,
			icon: Close
		},
		rmguest: { title: t.line.rmPersonTitle(NAME), body: c.rmGuest.body(NAME), yes: t.line.menuRemove, icon: Close },
		// G-31 signs out with a plain confirm: no danger, no icon (Account.svelte).
		signout: { ...t.you.account.signOutConfirm, danger: false },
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
		'toast-info': () => toast.info(t.chips.tag.ready),
		'toast-undo': () => toast.undo(t.toast.mineRemoved(SONG), { kind: 'playlist', id: 'pl-road', undo: 'u1' }),
		// The skip's words as PartyNowCard sends them: the TV says who skipped. (The gallery's Undo goes to its own sender.)
		'toast-tv': () =>
			toast.undo(t.toast.skipped(NAME, SONG), { kind: 'host', undo: 'u2' }, { tv: t.notice.skip({ by: 'Sam' }) }),
		// A host's: an icon, a TV line and a long name, the one that must stay whole beside the icon (#5289 follow-up).
		'toast-host': () =>
			toast.undo(
				t.toast.skipped('Christopher', SONG),
				{ kind: 'host', undo: 'u5' },
				{ icon: Skip, tv: t.notice.skip({ by: 'Maximiliana' }) }
			),
		'toast-action': () => toast.action(t.errors.duplicate, { label: t.toast.seeLine, onaction: () => {} }),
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

	// The gallery has no socket; its toasts' Undos are shown as they are online (S-05 §6 disables them otherwise).
	setRoomStatus({
		connection: 'online',
		get offline() {
			return navigator.onLine === false;
		},
		onStage: null,
		isHost: false,
		nameOf: () => undefined
	});

	onMount(() => {
		// The night's Undo is past its minute (too late); the crate's send fails (throws). The rest undo after a beat.
		setUndoSender(async (op) => {
			await done();
			if (op.kind === 'crate') throw new Error('network');
			return op.kind === 'night' ? { ok: false, why: t.toast.why.songChanged } : { ok: true };
		});
		const want = page.url.searchParams.get('c9');
		if (want && states[want]) states[want]();
		return () => setUndoSender(null);
	});
</script>

<EncToaster words={TOAST_WORDS} />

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
		back={s.head === 'back' ? { label: t.room.sheet.back, onclick: () => (open = null) } : undefined}
		tag={s.head === 'back' ? hostTag : undefined}
		lead={s.head === 'art' ? artLead : undefined}
		wideLead={s.head === 'art'}
		more={s.head === 'art' ? moreBtn : undefined}
		footer={s.footer ? foot : undefined}
		data-c9-state={id}
	>
		{#if s.body === 'loading'}
			<SkeletonRows count={3} />
		{:else if s.body === 'error'}
			<div class="error" role="alert">
				<!-- S-02's plate: its title and its body line. -->
				<p><b>{t.state.error.title}</b></p>
				<p>{t.state.error.body}</p>
				<Button variant="secondary" size="tap">{t.state.tryAgain}</Button>
			</div>
		{:else}
			<p>{t.line.sheetOwn}</p>
		{/if}
	</ResponsiveSheet>
{/each}

{#snippet hostTag()}<Tag variant="host" label={t.host.badge} />{/snippet}
{#snippet artLead()}<SongArt song={art} size="row" />{/snippet}
{#snippet moreBtn()}
	<Button variant="quiet" size="icon" aria-label={t.song.more(SONG)} aria-haspopup="menu"
		><More aria-hidden="true" /></Button
	>
{/snippet}
{#snippet foot()}
	<p>{t.line.sheetPlace(3)}</p>
	<Button block>{t.line.menuPlayNext}</Button>
{/snippet}

{#each Object.entries(confirms) as [id, k] (id)}
	<Confirm
		open={open === id}
		title={k.title}
		body={k.body}
		confirmLabel={k.yes}
		icon={k.icon}
		danger={k.danger}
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
