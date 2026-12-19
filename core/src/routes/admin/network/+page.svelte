<!-- A-14 Network and joining (#2092): the address on the TV's QR (`GET`/`PUT /api/admin/network`), whether phones can
  reach it (the box's own check and this browser's), whether it's https, and how guests join, with a new room code
  behind a confirm (`POST /api/admin/rooms/{id}/code`). -->
<script module lang="ts">
	// vite.config.ts `define`: true in dev and fixture builds only.
	declare const __ENCORE_FIXTURES__: boolean | undefined;
</script>

<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { onMount, untrack } from 'svelte';
	import { t } from '$lib/copy/en-admin';
	import { t as phone } from '$lib/copy';
	import { SEP } from '$lib/copy/sep';
	import type { NetworkInfo } from '$lib/contract/admin-http';
	import { adminRequest } from '$lib/admin/api';
	import { adminStore as s } from '$lib/admin/store.svelte';
	import { browserReaches, joinLink } from '$lib/admin/network';
	import { clockOf } from '$lib/admin/worker';
	import AdminPage from '$lib/admin/parts/AdminPage.svelte';
	import NeedsYouRow from '$lib/admin/parts/NeedsYouRow.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import QrBlock from '$lib/components/enc/qr/QrBlock.svelte';
	import { showCode } from '$lib/components/enc/qr/qr';
	import { Button } from '$lib/components/ui/button';
	import { toast } from '$lib/components/enc/toast/toast';

	const n = t.admin.network;
	const qrWords = { ...phone.qr, added: phone.song.add.done };
	const here = '/admin/network';
	// The href is expiredSignInHref's, built from this same-origin page.
	// eslint-disable-next-line svelte/no-navigation-without-resolve
	const lost = (href: string) => void goto(href, { replaceState: true });
	const call = <T,>(path: string, init: RequestInit = {}) =>
		adminRequest<T>(path, { headers: { 'content-type': 'application/json' }, ...init }, lost, here);

	let info = $state<NetworkInfo | null>(null);
	let failed = $state(false);
	let checking = $state(false);
	/** This browser's own answer: checked on open and by Check again. Only it gets the "this browser" lines. */
	let mine = $state<{ ok: boolean; at: string; origin: string } | null>(null);
	/** A pick on its way: its tick shows, but Forget waits for the box's answer (#5030). */
	let picking = $state(false);

	const off = $derived(s.offReason);
	const hidden = $derived(s.hidden.find((h) => h.checkId === 'join'));
	const split = $derived(mine && !mine.ok && info?.lastCheck?.ok === true);
	// No saved, configured or LAN address: phones have nothing to open, so nothing is checked (#5197).
	const noAddress = $derived(info !== null && !info.joinOrigin);
	// #5280: with no address, the one this browser used is the fix, one tap away (a PUT, with Undo).
	const offered = $derived(noAddress ? info?.options.find((o) => o.kind === 'here')?.origin : undefined);
	// One address is no choice: the QR card carries it, and the radios show only when there's more than one.
	const choosing = $derived((info?.options.length ?? 0) > 1);
	// The kept proxy address, once another is picked: it can be forgotten (#4926's nit).
	const forgettable = $derived(
		picking ? undefined : info?.options.find((o) => o.kind === 'proxy' && o.origin !== info?.joinOrigin)?.origin
	);

	const fixturesBuilt = typeof __ENCORE_FIXTURES__ !== 'undefined' && __ENCORE_FIXTURES__;
	const fixture = () => fixturesBuilt && s.fixture;
	async function load() {
		failed = false;
		const res = await call<NetworkInfo>('/api/admin/network');
		if (fixture()) return;
		if (res.ok) info = res.data;
		else failed = true;
	}
	onMount(() => void load());
	// The check on open, and on reconnect for a page opened offline (#4899): offline, the browser can't reach anything,
	// so its answer would be about itself, not the box.
	$effect(() => {
		if (info && !noAddress && !mine && !checking && !off && !fixture()) untrack(() => void checkAgain());
	});
	// A fixture box (D-32, as A-16's): the prototype's two addresses, and phones that reach the one it picked, which
	// this browser can't open (`encore.example.local`). Compiled out of other builds.
	$effect(() => {
		const b = s.box;
		if (!fixture() || !b) return;
		void import('$lib/admin/fixtures').then(({ networkFixture }) => {
			info = networkFixture(b, Date.now());
			mine = { ok: true, at: info.lastCheck!.at, origin: info.joinOrigin };
		});
	});

	/** `asked`: the button, not the check on open or after a pick, so only it toasts the pass. */
	async function checkAgain(asked = false) {
		if (!info || fixture()) return;
		checking = true;
		// The address checked, which the "can't reach" line names, not one picked while it ran (#5030).
		const origin = info.joinOrigin;
		const [box, ok] = await Promise.all([
			call<NonNullable<NetworkInfo['lastCheck']>>('/api/admin/network/check', { method: 'POST' }),
			browserReaches(origin)
		]);
		checking = false;
		if (box.ok && info) info = { ...info, lastCheck: box.data };
		mine = { ok, at: new Date().toISOString(), origin };
		if (asked && ok && box.ok && box.data.ok) toast.info(n.reach.ok, { durationMs: 4000 });
	}

	/** Pick a join address; Undo puts the old one back (D-46: a second PUT). */
	async function pick(origin: string, undoable = true) {
		const before = info?.joinOrigin;
		// §6: an optimistic tick. The old address's row lets go at once, and a refusal puts it back.
		if (info) info = { ...info, joinOrigin: origin };
		picking = true;
		const res = await call<NetworkInfo>('/api/admin/network', {
			method: 'PUT',
			body: JSON.stringify({ joinOrigin: origin })
		});
		picking = false;
		if (!res.ok) {
			if (info && before !== undefined && info.joinOrigin === origin) info = { ...info, joinOrigin: before };
			toast.fail(n.failed, { durationMs: 6000 });
			throw new Error('refused');
		}
		info = res.data;
		// Phones now use the new address: this browser checks that one.
		mine = null;
		void checkAgain();
		// `''` is a before too (#5280's Use): its Undo clears the address again.
		if (!undoable || before === undefined) return;
		toast.action(n.address.saved, {
			durationMs: 5_000,
			label: t.admin.library.undo,
			onaction: () => void pick(before, false).catch(() => {})
		});
	}

	async function forget() {
		const res = await call<NetworkInfo>('/api/admin/network', { method: 'DELETE' });
		if (!res.ok) {
			toast.fail(n.failed, { durationMs: 6000 });
			throw new Error('refused');
		}
		info = res.data;
		toast.info(n.address.forget.done, { durationMs: 4000 });
	}

	async function newCode() {
		const room = s.room;
		if (!room) return;
		const res = await call<{ code: string }>(`/api/admin/rooms/${encodeURIComponent(room.id)}/code`, {
			method: 'POST'
		});
		if (!res.ok) {
			toast.fail(n.failed, { durationMs: 6000 });
			throw new Error('refused');
		}
		// Spaced as the QR block shows it ("PINE 42").
		toast.info(n.newCode.done(showCode(res.data.code)), { durationMs: 4000 });
	}

	const kindLabel = (k: NetworkInfo['options'][number]['kind']) => n.address[k];
</script>

<AdminPage title={n.title} back={{ href: resolve('/admin/more'), label: t.admin.more.title }}>
	{#if failed}
		<p role="alert">
			{n.loadFailed}{SEP}<Button variant="quiet" size="mini" onclick={() => void load()}>{n.retry}</Button>
		</p>
	{:else if info}
		<!-- §4: two C12 check rows, the state word beside the words and the fix under them. Until this browser's answer
		  there is no state: the busy button says "Checking…" once. -->
		<ul class="checks">
			{#if noAddress && offered}
				{@const origin = offered}
				<NeedsYouRow level="no" title={n.reach.none} line="">
					{#snippet actions()}
						<Button
							variant="secondary"
							size="mini"
							disabled={picking || Boolean(off)}
							disabledReason={off}
							onclick={() => void pick(origin).catch(() => {})}
							>{n.reach.use(origin.replace(/^https?:\/\//, ''))}</Button
						>
					{/snippet}
				</NeedsYouRow>
			{:else if noAddress}
				<NeedsYouRow level="no" title={n.reach.none} line={n.reach.noneLine} />
			{:else}
				<!-- Offline before any answer: off, not a check that seems to run (#4899); Check again's reason says why. -->
				<NeedsYouRow
					level={mine ? (mine.ok ? 'ok' : 'no') : off ? 'off' : 'info'}
					chip={mine || off ? undefined : n.checking}
					spinner={!mine && !off}
					title={mine && !mine.ok ? n.reach.no : n.reach.ok}
					line={mine
						? (mine.ok ? n.reach.okLine(clockOf(mine.at)) : n.reach.noLine(mine.origin)) +
							(split ? ` ${n.reach.split}` : '')
						: ''}
				>
					{#snippet actions()}
						<Button
							variant="secondary"
							size="mini"
							loading={checking}
							loadingLabel={n.checking}
							disabled={checking || Boolean(off)}
							disabledReason={off}
							onclick={() => void checkAgain(true)}>{n.check}</Button
						>
					{/snippet}
				</NeedsYouRow>
			{/if}
			{#if info.https}
				<NeedsYouRow level="ok" title={n.https.ok} line="" />
			{:else}
				<NeedsYouRow level="warn" title={n.https.http} line={n.https.httpLine}>
					{#snippet detail()}
						{#if hidden}<small class="hid">{n.hiddenBy(hidden.byName, hidden.role)}</small>{/if}
					{/snippet}
					{#snippet actions()}
						<Button variant="secondary" size="mini" href={resolve('/admin/about')}>{n.https.fix}</Button>
					{/snippet}
				</NeedsYouRow>
			{/if}
		</ul>

		{#if choosing || forgettable}
			<div class="addr">
				{#if choosing}
					<SettingsGroup title={n.address.title} radiogroup={n.address.title}>
						{#each info.options as o (o.origin)}
							<SettingsRow
								label={o.origin}
								helper={kindLabel(o.kind)}
								disabledReason={off}
								control={{
									kind: 'radio',
									group: 'join',
									checked: info.joinOrigin === o.origin,
									onchange: () => pick(o.origin)
								}}
							/>
						{/each}
					</SettingsGroup>
				{/if}
				{#if forgettable}
					<SettingsGroup>
						<SettingsRow
							label={n.address.forget.row}
							helper={forgettable}
							disabledReason={off}
							control={{
								kind: 'destructive',
								confirm: {
									title: n.address.forget.title(forgettable),
									body: n.address.forget.body,
									confirmLabel: n.address.forget.yes,
									danger: true,
									onconfirm: forget
								}
							}}
						/>
					</SettingsGroup>
				{/if}
			</div>
		{/if}
	{/if}

	<!-- The prototype's `.card` How guests join; the new code is its own group under it (§3, R21). -->
	<!-- No address: a QR of the relative /join link would open nothing on a phone (#5197). -->
	<!-- A failed read has no join link to draw: the card waits for Try again, not a QR that never loads (#5287). -->
	{#if !noAddress && !failed && (!info || s.room)}
		<section class="card" aria-labelledby="hj">
			<h2 id="hj">{n.join.title}</h2>
			<div class="qr">
				{#if info && s.room}
					<!-- §5 (#3877): the address and the "Room code" label beside the QR, whichever address is picked. -->
					<QrBlock
						url={joinLink(info.joinOrigin, s.room.code)}
						code={s.room.code}
						caption={n.newCode.group}
						address={info.joinOrigin.replace(/^https?:\/\//, '')}
						state="default"
						words={qrWords}
					/>
				{:else}
					<QrBlock url="" code="" address="" state="loading" words={qrWords} />
				{/if}
			</div>
		</section>
	{/if}
	<!-- #5279: no room yet, so no code to replace; the group waits for the first room. -->
	{#if s.room}
		<div data-region="room-code">
			<SettingsGroup title={n.newCode.group}>
				<SettingsRow
					label={n.newCode.row}
					disabledReason={off}
					control={{
						kind: 'destructive',
						confirm: {
							title: n.newCode.title,
							body: n.newCode.body,
							confirmLabel: n.newCode.yes,
							danger: true,
							onconfirm: newCode
						}
					}}
				/>
			</SettingsGroup>
		</div>
	{/if}
</AdminPage>

<style>
	.checks {
		display: grid;
		gap: var(--enc-space-xs);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.checks .hid {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-semibold);
	}
	/* Each address in the mono face (§4), as the prototype's `<b><code>`. */
	.addr :global([role='radio'] .tx > b) {
		font-family: var(--enc-font-family-mono);
		font-size: var(--enc-font-size-phone-small);
		overflow-wrap: anywhere;
	}
	/* The prototype's `.card`, its heading in the small sign face as A-13's. */
	.card {
		display: grid;
		gap: var(--enc-space-md);
		min-width: 0;
		padding: var(--enc-space-base);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.card h2 {
		margin: 0;
		color: var(--enc-color-text-secondary);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-label);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		letter-spacing: var(--enc-font-tracking-display);
		line-height: var(--enc-font-line-height-tight);
	}
	/* The QR beside its words (§3), under them once the row is too narrow (QrBlock wraps). */
	.qr {
		display: grid;
		min-width: 0;
	}
</style>
