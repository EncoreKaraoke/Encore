<!-- G-01 Join, name and colour (D-33, D-27): say who you are and step in. One field, a colour picked for you, one
  button. Change colour is a shallow state of this URL (Back returns to the name). A name already here tonight asks
  "Is that you?" first. I'm in joins and replaces this entry with home (AR-30), with no toast.
  The load decides the view: a changed code, an ended party, a full one or a wrong code shows in place. A phone the
  preview recognises is welcomed back first (G-03), with Start singing and I'm someone else. A full party is S-11 in
  place: its cap and name, Try again (a sent form goes again with its opId) and Back to the start. G-04's log in is a
  shallow sheet at `/join/[code]/login`, from Welcome back or a refused "That's me", or cold from that URL.
  The page (`/join/[code]/+page.svelte`) shows Finding / Still looking until the preview is in, then this. On a cold
  load the party's sign flickers on once (the flicker-on exception), never with reduced motion.
  shortcut: a changed or wrong code shows its plate with a way to G-02 rather than G-02's boxes in place. -->
<script module lang="ts">
	// vite.config.ts `define`: true in dev and fixture builds only.
	declare const __ENCORE_FIXTURES__: boolean | undefined;
</script>

<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { goto, invalidateAll, pushState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { offlineNow } from '$lib/party/connection-banner.svelte';
	import { api } from '$lib/party/api';
	import type { Slot } from '$lib/contract';
	import { NAME_MAX } from '$lib/contract/join';
	import type { PersonView } from '$lib/party/types';
	import { connectParty } from '$lib/client/shell/session';
	import { joinNext, withJoinNext } from '$lib/join-next';
	import { dismiss, liveToast, toast } from '$lib/components/enc/toast/toast';
	import { Button } from '$lib/components/ui/button';
	import { Alert, AlertDescription, AlertTitle } from '$lib/components/ui/alert';
	import MomentShell from '$lib/client/moment/MomentShell.svelte';
	import ScreenBanner from '$lib/client/shell/ScreenBanner.svelte';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import SlotPicker from '$lib/components/enc/singer/SlotPicker.svelte';
	import AlertIcon from '$lib/components/enc/icons/Alert.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import Mic from '$lib/components/enc/icons/Mic.svelte';
	import Moon from '$lib/components/enc/icons/Moon.svelte';
	import Qr from '$lib/components/enc/icons/Qr.svelte';
	import People from '$lib/components/enc/icons/People.svelte';
	import Restart from '$lib/components/enc/icons/Restart.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import User from '$lib/components/enc/icons/User.svelte';
	import {
		clashOf,
		cutName,
		fullGivesWay,
		joinedAs,
		returnFallsToName,
		someoneElse,
		takenName,
		type JoinLookup
	} from '$lib/client/join/name';
	import { motion } from '$lib/design/motion';
	import LoginSheet from '$lib/client/join/LoginSheet.svelte';
	import { forgetThisPhone } from '$lib/client/playlists/cache';
	import { announceSession, onSessionChange } from '$lib/session-channel';
	import { closeSheetTo, openSheet, openSheetCold } from '$lib/client/shell/history.svelte';
	import { uuid } from '$lib/uuid';

	interface Props {
		data: { code: string } & JoinLookup;
		/** This page was a cold load, so its party sign flickers on, once (§9). */
		flicker?: boolean;
		/** The router has started (the page's first afterNavigate ran), so a shallow state can be written. */
		routed: boolean;
	}
	let { data, flicker = false, routed }: Props = $props();
	const preview = $derived(data.preview);
	// §9: on the first render of a cold load only, and never with reduced motion.
	const lit = untrack(() => flicker) && !motion.reduced;
	// Loaded at `/join/[code]/login` (its route renders this page): G-04's sheet opens over it on its entry (AR-32).
	const cold = untrack(() => page.url.pathname.endsWith('/login'));

	// The form starts from the first preview; a later refetch never overwrites what the guest typed or picked.
	const first = untrack(() => data.preview);
	let name = $state(first?.you?.name ?? '');
	let slot = $state<Slot>(first?.you?.slot ?? first?.suggestedSlot ?? 1);
	const trimmed = $derived(name.trim());
	// The clash plate stays until a choice is made; "I'm someone else" changes the name, which clears it.
	// A name a refused join says is taken counts at once, before the next preview lands (#4996).
	let taken = $state<string[]>([]);
	const clash = $derived(preview ? clashOf(trimmed, [...preview.names, ...taken]) : null);
	let joining = $state(false);
	let failed = $state<string | null>(null);
	// A refusal's plate is about the name it was sent with: editing the name clears it.
	$effect(() => {
		void trimmed;
		untrack(() => (failed = null));
	});
	// One opId from the first tap, reused on a retry, so a lost answer never makes two singers (D-20).
	let opId: string | null = null;

	const offline = $derived(offlineNow(party.connection));
	const colourView = $derived(page.state.join === 'colour');
	// G-03: a phone the preview recognises (server-derived `you`, from its cookies only) is welcomed back, until it
	// says it's someone else or its returning join can't be made as itself.
	let someone = $state(false);
	const back = $derived(data.view === 'name' && !!preview?.you && !someone);
	let backHead = $state<HTMLElement | null>(null);
	// The chip shows the name, not "You" (G-03 §4).
	const you = $derived<PersonView | null>(
		preview?.you
			? {
					id: 'you',
					name: preview.you.name,
					firstName: preview.you.name,
					slot: preview.you.slot,
					here: true,
					away: false,
					isHost: false,
					joinedAt: '',
					sungTonight: 0
				}
			: null
	);
	const me = $derived<PersonView>({
		id: 'pending',
		name: trimmed,
		firstName: trimmed,
		slot,
		here: true,
		away: false,
		isHost: false,
		joinedAt: '',
		sungTonight: 0
	});

	let field = $state<HTMLInputElement | null>(null);
	let colourLink = $state<HTMLElement | null>(null);
	let colourHead = $state<HTMLElement | null>(null);
	// §7: the preview is read again every 15 s while the page shows (headcount, who's singing, taken colours, a night
	// that ended); there is no socket before joining.
	$effect(() => {
		const id = setInterval(() => {
			if (document.visibilityState === 'visible' && !joining) void invalidateAll();
		}, 15_000);
		return () => clearInterval(id);
	});
	// The keyboard is the whole task: the field takes focus on arrival, cold or from G-02 (§6). Welcome back's heading
	// takes it instead, so a screen reader hears "Hi again" first (G-03 §6).
	onMount(() => {
		if (!cold) (back ? backHead : field)?.focus({ preventScroll: true });
		// #996: another tab of this phone joined, so AR-31's guard sends this one home as that singer. A tab coming to the
		// front asks too, for the message a frozen browser never delivered (as G-02 does).
		const ask = () => joining || void invalidateAll();
		const onVisible = () => document.visibilityState === 'visible' && ask();
		document.addEventListener('visibilitychange', onVisible);
		const stop = onSessionChange(ask);
		return () => {
			stop();
			document.removeEventListener('visibilitychange', onVisible);
		};
	});
	// A cold sheet opens once the router has started (`routed`, the page's first afterNavigate): a shallow state can't
	// be written during hydration, and that first afterNavigate still runs inside it, so the write waits one task.
	let coldOpened = false;
	$effect(() => {
		if (!routed || !cold || coldOpened) return;
		coldOpened = true;
		setTimeout(() => openLogin(first?.you?.name ?? '', true));
	});
	// D-32 `?state=join-colour` (#2840): a fixture build opens the colour view on load, named Sam as the prototype's
	// `#join-colour` seeds it, for G-01's parity pair.
	let colourAsked =
		typeof __ENCORE_FIXTURES__ !== 'undefined' &&
		__ENCORE_FIXTURES__ &&
		(page.url.searchParams.get('state') ?? '').split(',').includes('join-colour');
	$effect(() => {
		if (!routed || !colourAsked) return;
		colourAsked = false;
		name = 'Sam';
		setTimeout(() => pushState('', { join: 'colour' }));
	});

	// G-04: the log-in sheet, its name filled from the recognised phone or what was typed before That's me.
	const loginOpen = $derived(page.state.sheet === 'login');
	let loginName = $state('');
	let loggedInAs: string | null = null;
	function openLogin(prefill: string, onThisEntry = false): void {
		loginName = prefill;
		if (onThisEntry) openSheetCold('login');
		else openSheet(resolve(`/join/${data.code}/login`), 'login');
	}
	const closeLogin = () => closeSheetTo(resolve(`/join/${data.code}`));
	// #2947: where a bounced visitor was going, read once: G-04's sheet entry leaves the query behind.
	const next = untrack(() => page.url.searchParams.get('next'));
	/** Logged in: the sheet's entry goes first, so after the join Back reaches neither it nor this moment (AR-30). */
	async function loggedIn(as: string): Promise<void> {
		// Only while it is still open: a Back during "Logging in…" already took its entry (#4916).
		if (loginOpen) await closeLogin();
		loggedInAs = as;
		opId = null;
		await join(true);
	}
	// The colour view's heading takes focus; Back returns it to Change colour.
	let wasColour = false;
	$effect(() => {
		const now = colourView;
		void tick().then(() => {
			if (now) colourHead?.focus();
			else if (wasColour) colourLink?.focus();
			wasColour = now;
		});
	});

	// R5-02: an empty name says why on a tap (P3); while a clash asks, its plate is the reason, so I'm in just dims.
	// The colour view draws no plate, so there the tap says the clash itself (C-BTN-02, #5001).
	const needName = $derived(trimmed ? undefined : t.join.name.needName);
	const holdReason = $derived(needName ?? (colourView && clash ? t.join.name.clashBody(clash) : undefined));
	// #5158: a name typed settles "Type a name first", so its toast goes rather than being read out again on landing.
	$effect(() => {
		const live = liveToast.current;
		if (trimmed && live?.content.message === t.join.name.needName) untrack(() => dismiss(live.id));
	});

	async function join(returning = false): Promise<void> {
		if (joining || offline || (!returning && (!trimmed || clash))) return;
		joining = true;
		failed = null;
		opId ??= uuid();
		const body = returning
			? { code: data.code, opId, returning: true }
			: { code: data.code, opId, name: cutName(trimmed), slot };
		const out = await api.post<{ me?: { name: string } }>('/api/join', body);
		// G-04's toast is for the returning join its log in started, answered once (#4996).
		const loggedAs = returning ? loggedInAs : null;
		loggedInAs = null;
		if (!out.ok) {
			joining = false;
			const code = out.code;
			if (code !== 'room_full') fullAt = null;
			// No answer (a drop the connection state may not show): say so; a tap sends it again with the same opId.
			if (code === 'network') {
				failed = t.state.couldntSave;
				return;
			}
			// S-11: full between the preview and the tap. The typed name stays, and Try again sends it again (same opId).
			if (code === 'room_full') {
				fullAt = { cap: Number(out.detail?.cap) || preview?.cap || 0, returning };
				return;
			}
			// A join that can't happen any more: the load says which view (ended, changed) on a fresh read.
			if (code === 'room_ended' || code === 'code_expired' || code === 'not_found')
				return void goto(page.url.pathname, { replaceState: true, invalidateAll: true });
			// G-03 §5: Welcome back that can't come back as itself is the name view, name and colour kept.
			if (back && returnFallsToName(code)) {
				someone = true;
				opId = null;
				// #5322: taken since the load, so the clash plate asks on arrival, as on the name view below.
				if (code === 'duplicate') {
					taken = [...taken, takenName(out.detail?.name, trimmed)];
					void invalidateAll();
				}
				return void tick().then(() => field?.focus());
			}
			// "That's me" from a phone that isn't theirs (401): G-04's log in, with the name typed (G-01 §6, R1).
			if (code === 'not_joined') return openLogin(trimmed);
			// Taken since the last read (#4915): the clash plate asks "Is that you?" itself, at once (#4996), and the names are
			// read again. That's me refused while the plate asks: this phone isn't that person's, so G-04's log in, as for a
			// 401; refused again straight after a log in, the error plate, so the tap is never silent.
			if (code === 'duplicate') {
				opId = null;
				const asked = !!clash;
				taken = [...taken, takenName(out.detail?.name, trimmed)];
				void invalidateAll();
				if (!asked && clash) return;
				if (asked && returning && !loggedAs) return openLogin(trimmed);
				if (asked) {
					failed = t.state.error.bodyNoPlace;
					return;
				}
			}
			// G-01 §5 (#5001): the box still starting is S-09, which the layout draws once the loads are read again.
			if (code === 'starting') return void invalidateAll();
			// shortcut: a 500 is this plate rather than S-02, until the page can hand a fault to +error (as LoginSheet).
			failed =
				code === 'rate_limited'
					? t.errors.rate_limited
					: code === 'duplicate'
						? t.join.name.clashBody(trimmed)
						: code === 'bad_request'
							? t.errors.bad_request(NAME_MAX)
							: t.state.error.bodyNoPlace;
			return;
		}
		// "That's me" joins as the person this phone is kept as, which the server decides from its cookies alone: when
		// that's not the name on the plate, say who you're in as. G-03's Start singing has no plate and says nothing.
		// After G-04's log in, its own toast says who.
		const as = returning && clash && !loggedAs ? joinedAs(out.data.me?.name, clash) : null;
		if (loggedAs) toast.info(t.join.login.done(loggedAs), { icon: Check });
		else if (as) toast.info(t.join.name.joinedAs(as));
		// In: the last guest's playlist copies go before anything can read them (#2645 review). The socket this page
		// opened before the join closes, and home (Discover, `/`) dials its own as the singer just joined.
		forgetThisPhone();
		connectParty().close();
		// The phone's other tabs become this singer too (#996).
		announceSession();
		// #2947: back to the page a bounced visitor asked for, checked again here; else home.
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- joinNext's same-origin phone path, or `/`
		await goto(joinNext(next), { replaceState: true });
	}

	function other(): void {
		name = someoneElse(name);
		toast.info(t.join.name.clashAdded);
		void tick().then(() => {
			field?.focus();
			field?.select();
		});
	}

	/** G-03 "I'm someone else": G-01's name view on the same URL, empty, with the suggested colour. The device cookie
	 *  stays until a new join succeeds (the server swaps it then). */
	function notMe(): void {
		someone = true;
		name = '';
		slot = preview?.suggestedSlot ?? slot;
		opId = null;
		void tick().then(() => field?.focus());
	}

	function toCode(): void {
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve()'s path plus a checked `?next=`
		void goto(withJoinNext(resolve('/join'), next), { replaceState: true });
	}

	// S-11, the party is full: from the preview (`full`), or from a join refused `409 room_full` after the form was sent.
	let fullAt = $state<{ cap: number; returning: boolean } | null>(null);
	const full = $derived(data.view === 'full' || !!fullAt);
	const cap = $derived(fullAt?.cap || preview?.cap || 0);
	// #5303: a name taken while S-11 shows leaves its Try again nothing to send; the name view's plate asks instead. A
	// refresh that finds the code changed or wrong shows that, not S-11 (#5304).
	$effect(() => {
		if (fullGivesWay(fullAt, clash, data.view)) untrack(() => (fullAt = null));
	});
	let retrying = $state(false);
	/** Try again (§6): a sent form is sent again with its opId; otherwise the preview is read again. No toast. */
	async function retry(): Promise<void> {
		if (retrying || offline) return;
		retrying = true;
		// S-11 stays up, Try again busy, until the join answers: `join` clears `fullAt` on any other refusal (#5079).
		if (fullAt) await join(fullAt.returning);
		else await invalidateAll();
		retrying = false;
	}
	// §6: S-11's heading takes focus when it shows, from the preview or a refused join (#5080).
	$effect(() => {
		if (full) void tick().then(() => document.querySelector<HTMLElement>('[data-screen="S-11"] h1')?.focus());
	});
</script>

<!-- §6 Back is Enter or Escape: the colour view's Escape goes back to the name, as its Back does (#5001). -->
<svelte:window
	onkeydown={(e) => {
		if (e.key === 'Escape' && colourView && !e.defaultPrevented) history.back();
	}}
/>

{#if data.view === 'ended'}
	<MomentShell screen="G-01" icon={Moon} tone="late" title={t.join.ended.title}>
		{#snippet actions()}
			<Button variant="primary" size="action" block onclick={toCode}
				><Qr aria-hidden="true" />{t.join.ended.scan}</Button
			>
			<Button variant="quiet" size="action" block onclick={toCode}>{t.join.ended.typeCode}</Button>
		{/snippet}
	</MomentShell>
{:else if full}
	<MomentShell
		screen="S-11"
		icon={People}
		tone="late"
		title={t.join.full.title}
		text={preview ? t.join.full.body(cap) : undefined}
	>
		{#snippet actions()}
			<Button
				variant="primary"
				size="action"
				block
				loading={retrying}
				loadingLabel={t.state.tryAgain}
				offline={offline}
				onclick={() => void retry()}><Restart aria-hidden="true" />{t.state.tryAgain}</Button
			>
			<Button variant="quiet" size="action" block onclick={toCode}>{t.state.removed.start}</Button>
		{/snippet}
	</MomentShell>
{:else if data.view !== 'name' || !preview}
	{@const expired = data.view === 'expired'}
	<MomentShell
		screen="G-01"
		icon={expired ? Clock : AlertIcon}
		tone="err"
		title={expired ? t.join.code.expiredTitle : data.view === 'rate' ? t.errors.rate_limited : t.join.code.wrongTitle}
		text={expired ? t.join.code.expiredBody : data.view === 'rate' ? undefined : t.join.code.wrongBody}
	>
		{#snippet actions()}
			{#if data.view === 'rate'}
				<!-- A preview refused 429 is asked again in place (§5, #5001), with Type a room code kept. -->
				<Button
					variant="primary"
					size="action"
					block
					loading={retrying}
					loadingLabel={t.state.tryAgain}
					offline={offline}
					onclick={() => void retry()}><Restart aria-hidden="true" />{t.state.tryAgain}</Button
				>
			{/if}
			<Button variant={data.view === 'rate' ? 'quiet' : 'primary'} size="action" block onclick={toCode}
				>{t.join.ended.typeCode}</Button
			>
		{/snippet}
	</MomentShell>
{:else if back && you}
	<main data-region="moment" data-screen="G-03" class="g01">
		<div class="col">
			<ScreenBanner />
			<div class="head back" data-region="moment-head">
				<!-- R5-07: the party's name alone; the sign below greets. -->
				{#if preview.party}<p class="lead">{preview.party}</p>{/if}
				<SingerChip person={you} size="lg" />
				<h1 class="sign neon-text" tabindex="-1" bind:this={backHead} data-t={t.join.back.title(you.name)}>
					{t.join.back.title(you.name)}
				</h1>
			</div>
			{#if failed}
				<Alert variant="error" role="alert" data-plate="error"
					><AlertIcon aria-hidden="true" /><AlertTitle>{failed}</AlertTitle></Alert
				>
			{/if}
			<div class="go flow" data-region="moment-actions">
				<Button
					variant="primary"
					size="action"
					block
					loading={joining}
					loadingLabel={t.join.back.cta}
					offline={offline}
					onclick={() => void join(true)}><Mic aria-hidden="true" />{t.join.back.cta}</Button
				>
				<!-- While Start singing is on its way (its own loading state says so) these two do nothing, rather than
				  disable with no reason to give (C-BTN-02 over G-03 §5; FRONTEND records it). -->
				<Button variant="quiet" size="action" block onclick={() => joining || notMe()}>{t.join.name.clashOther}</Button>
				<Button variant="quiet" size="action" block onclick={() => joining || openLogin(you.name)}
					><User aria-hidden="true" />{t.join.login.cta}</Button
				>
			</div>
		</div>
	</main>
{:else}
	<main data-region="moment" data-screen="G-01" class="g01">
		<form
			class="col"
			novalidate
			onsubmit={(e) => {
				e.preventDefault();
				void join();
			}}
		>
			<ScreenBanner />
			{#if colourView}
				<div class="top" data-region="moment-head">
					<Button variant="secondary" size="icon" aria-label={t.nav.back} onclick={() => history.back()}
						><Back aria-hidden="true" /></Button
					>
					<h2 class="ctitle" tabindex="-1" bind:this={colourHead}>
						{t.join.colour.title(trimmed || t.singer.you)}
					</h2>
				</div>
				<SlotPicker
					bind:value={slot}
					words={{ ...t.join.colour, taken: t.you.name.slotTaken }}
					taken={preview.taken}
					initial={trimmed}
					onchange={() => {}}
				/>
				<div class="preview">
					<SingerChip person={me} size="lg" blank={!trimmed} truncate />
				</div>
			{:else}
				<div class="head" data-region="moment-head">
					<!-- #4726: a room with no name yet draws no empty sign, and its lead names the screen. -->
					{#if preview.party}
						<p class="lead">{t.join.name.joining}</p>
						<div data-motion-exception="flicker-on">
							<h1 class="sign neon-text" class:lit={lit} data-t={preview.party}>{preview.party}</h1>
						</div>
					{:else}
						<h1 class="lead">{t.join.name.joining}</h1>
					{/if}
					<p class="live"><i aria-hidden="true"></i>{t.join.name.here(preview.here, preview.now?.firstName)}</p>
				</div>

				<div class="form" data-region="join-form">
					<div class="field">
						<label for="join-name">{t.join.name.label}</label>
						<input
							id="join-name"
							bind:this={field}
							bind:value={name}
							maxlength={NAME_MAX}
							autocomplete="nickname"
							autocapitalize="words"
							enterkeyhint="go"
							readonly={joining}
						/>
					</div>

					{#if clash}
						<Alert variant="warn" role="alert" data-plate="clash">
							<AlertTitle>{t.join.name.clashTitle(clash)}</AlertTitle>
							<AlertDescription>{t.join.name.clashBody(clash)}</AlertDescription>
							<div class="twin">
								<Button variant="secondary" size="tap" offline={offline} onclick={() => void join(true)}
									>{t.join.name.clashMe}</Button
								>
								<Button variant="quiet" size="tap" onclick={other}>{t.join.name.clashOther}</Button>
							</div>
						</Alert>
					{/if}
					{#if failed}
						<Alert variant="error" role="alert" data-plate="error"
							><AlertIcon aria-hidden="true" /><AlertTitle>{failed}</AlertTitle></Alert
						>
					{/if}

					<div class="preview">
						<SingerChip person={me} size="lg" blank={!trimmed} truncate />
						<p>
							<button type="button" class="lnk" bind:this={colourLink} onclick={() => pushState('', { join: 'colour' })}
								>{t.join.name.changeColour}</button
							>
						</p>
					</div>
				</div>
			{/if}

			<div class="go" data-region="moment-actions">
				<Button
					type="submit"
					variant="primary"
					size="action"
					block
					loading={joining}
					loadingLabel={t.join.name.cta}
					disabled={!!needName || !!clash || joining}
					disabledReason={holdReason}
					reasonToast
					offline={offline}><Mic aria-hidden="true" />{t.join.name.cta}</Button
				>
			</div>
		</form>
	</main>
{/if}

{#if data.view === 'name' && preview}
	<LoginSheet open={loginOpen} prefill={loginName} onclose={() => void closeLogin()} onin={loggedIn} />
{/if}

<style>
	.g01 {
		box-sizing: border-box;
		min-height: 100dvh;
		display: flex;
		width: 100%;
	}
	/* §3: one column; 1.3 phone columns at most from the tablet up, centred both ways from wide. */
	.col {
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-lg);
		width: 100%;
		padding: var(--enc-space-xs) var(--enc-space-base) var(--enc-space-xl);
	}
	/* The prototype's `--colw` is the content's width, so the column adds its own insets to it. */
	@media (min-width: 37.5em) {
		.col {
			max-width: calc(var(--enc-size-phone) * 1.3 + var(--enc-space-base) * 2);
			margin-inline: auto;
		}
	}
	@media (min-width: 64em) {
		.col {
			margin-block: auto;
		}
		.go {
			margin-top: 0;
		}
	}
	/* The prototype's lead, sign and headcount stack in plain flow: no gap, and the headcount's line box as its. */
	.head {
		display: block;
	}
	/* G-03 §3: lead, chip, sign, from the top of the column. */
	.head.back {
		display: grid;
		justify-items: start;
		gap: var(--enc-space-md);
		padding-top: var(--enc-space-2xl);
	}
	/* The sign takes focus on arrival so a screen reader starts there; it is not a control, so it draws no ring. */
	.head.back .sign {
		outline: none;
	}
	.lead {
		margin: 0;
		/* The h1 form (#4726) keeps the lead's look, not the page heading's. */
		font: inherit;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-body);
		text-wrap: pretty;
	}
	/* The party's name as the neon sign (§3.2): it wraps, never truncates. */
	.sign {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-black);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-display);
		line-height: var(--enc-font-line-height-tight);
		text-wrap: balance;
		/* The prototype's `.neon`: a blurred copy of the words behind them (glow.css `neon-text`), not a text shadow. */
		--enc-glow-color: var(--enc-phase-accent, var(--enc-color-accent-primary));
	}
	.sign::before {
		/* The copy is light, not words: an empty alt keeps it out of the heading's name. */
		content: attr(data-t) / '';
		opacity: calc(var(--enc-glow-opacity-text) * var(--enc-phase-glow-strength, 1));
	}
	/* §9: the party's sign flickers on, opacity in steps, under the flicker-on exception (DS-21, OD-03). */
	.sign.lit {
		animation: join-flicker var(--enc-motion-duration-flicker) steps(1) both;
	}
	@keyframes join-flicker {
		0%,
		12%,
		30% {
			opacity: 0.15;
		}
		8%,
		22%,
		40%,
		100% {
			opacity: 1;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.sign.lit {
			animation: none;
		}
	}
	:global(html[data-motion='reduce']) .sign.lit {
		animation: none;
	}
	.live {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-xs);
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.live i {
		width: var(--enc-space-xs);
		height: var(--enc-space-xs);
		border-radius: 50%;
		background: var(--enc-color-accent-cheer);
		--enc-glow-color: var(--enc-color-accent-cheer);
		box-shadow: var(--enc-glow-sm);
	}
	/* The prototype's field (label, input) is `xs` apart; the field and the preview are the page's `lg`. */
	/* #4598: the column never grows to the chip's one-line name (a flex and a grid item's min-width is its content's);
	   a long name is cut inside the chip instead, as on the TV. */
	.form {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--enc-space-lg);
		min-width: 0;
	}
	.field {
		display: grid;
		gap: var(--enc-space-xs);
	}
	label {
		font-weight: var(--enc-font-weight-bold);
	}
	/* The name field (§3.3): 56 high, text at least 16 px, the focus edge and halo. */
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
	/* The hint is the prototype's `.inp` placeholder: secondary, not the browser's grey. */
	input::placeholder {
		color: var(--enc-color-text-secondary);
		opacity: 1;
	}
	input:focus-visible {
		outline: var(--enc-border-tube-pressed) solid var(--enc-color-accent-focus-halo);
		border-color: var(--enc-color-accent-focus);
	}
	.twin {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-sm);
	}
	.preview {
		min-width: 0;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-md);
		padding: var(--enc-space-md);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-sunken);
	}
	.preview p {
		margin: 0;
		flex: 1 1 calc(var(--enc-size-tile-rail) * 1.2);
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
		text-wrap: pretty;
	}
	.lnk {
		appearance: none;
		padding: 0;
		border: 0;
		background: none;
		color: var(--enc-color-accent-add);
		font: inherit;
		font-weight: var(--enc-font-weight-semibold);
		text-decoration: underline;
		text-underline-offset: 0.2em;
		cursor: pointer;
		/* The prototype's `.lnk`: a 44 px target that stays in the line, its reach taken back by the margin. */
		display: inline-block;
		padding-block: calc((var(--enc-size-tap-min) - 1lh) / 2);
		margin-block: calc((1lh - var(--enc-size-tap-min)) / 2);
	}
	.top {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
	}
	.ctitle {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-title);
		line-height: var(--enc-font-line-height-tight);
		outline: none;
	}
	/* The action, pinned at the bottom so content scrolls under it (§3.6, R4A-03). */
	.go {
		/* The prototype's `.go.stick`, whose `-xl` is off its scroller's padding; the page scrolls here, which has none. */
		position: sticky;
		bottom: 0;
		margin-top: auto;
		/* It eats the column's bottom inset, so the button sits `xl` off the edge. */
		margin-bottom: calc(var(--enc-space-xl) * -1);
		display: grid;
		/* The reason under a held button is centred, as the prototype's `.reason`. */
		text-align: center;
		gap: var(--enc-space-sm);
		padding: var(--enc-space-lg) 0 var(--enc-space-xl);
		background: linear-gradient(transparent, var(--enc-phase-bg, var(--enc-color-surface-base)) var(--enc-space-lg));
	}
	/* G-03's actions are the prototype's plain `.go`, in flow under the body: nothing scrolls under them. */
	.go.flow {
		position: static;
		margin-bottom: 0;
		padding: var(--enc-space-xs) 0 0;
		background: none;
	}
</style>
