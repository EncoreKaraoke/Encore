<!-- A-17 Accounts (/admin/accounts): every saved account, last seen newest first, 50 a page (D-46), each row a link to
  its A-18. Each login's admin power is a switch here too (#2096): giving it needs the key's own session and asks first
  (R4B-01), taking it away doesn't. The server signs that person's kept phones out when it's given. Back is the More hub. -->
<script module lang="ts">
	// vite.config.ts `define`: true in dev and fixture builds only.
	declare const __ENCORE_FIXTURES__: boolean | undefined;
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '$lib/copy/en-admin';
	import type { AccountRow } from '$lib/contract/admin-http';
	import type { PersonView } from '$lib/party/types';
	import { adminRequest } from '$lib/admin/api';
	import { ACCOUNTS_CHANGED } from '$lib/admin/accounts';
	import { agoText } from '$lib/admin/parts/ago';
	import AdminPage from '$lib/admin/parts/AdminPage.svelte';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Switch } from '$lib/components/ui/switch';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import * as AlertDialog from '$lib/components/ui/alert-dialog';

	let { data } = $props();
	const k = t.admin.accounts;
	const p = t.admin.account.power;
	const HERE = '/admin/accounts';
	const fixturesBuilt = typeof __ENCORE_FIXTURES__ !== 'undefined' && __ENCORE_FIXTURES__;
	// ADM-SH-13: the href is `/admin/sign-in?expired=1&next=…`, built by `expiredSignInHref`; Back skips this page.
	// eslint-disable-next-line svelte/no-navigation-without-resolve
	const lost = (href: string) => void goto(href, { replaceState: true });

	let rows = $state<AccountRow[] | null>(null);
	let next = $state<string | undefined>(undefined);
	let failed = $state(false);
	let now = $state(Date.now());

	async function load(cursor?: string): Promise<void> {
		failed = false;
		const q = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
		const res = await adminRequest<{ items: AccountRow[]; next?: string }>(`/api/admin/accounts${q}`, {}, lost, HERE);
		if (!res.ok) return void (failed = true);
		now = Date.now();
		// A fixture build's box (the parity pairs, as A-18's): the real core never saw the prototype's accounts, so its
		// list is theirs, in admin-data.js's order.
		if (fixturesBuilt && !cursor && !res.data.items.length && page.url.searchParams.has('at')) {
			const { accountsFixture } = await import('$lib/admin/fixtures');
			return void ((rows = accountsFixture(now, page.url.searchParams.get('at'))), (next = undefined));
		}
		rows = cursor ? [...(rows ?? []), ...res.data.items] : res.data.items;
		next = res.data.next;
	}
	onMount(() => {
		void load();
		// §7: refetched on focus (and so after returning from A-18), and when A-18's Undo puts an account back.
		const focus = () => void load();
		window.addEventListener('focus', focus);
		window.addEventListener(ACCOUNTS_CHANGED, focus);
		return () => {
			window.removeEventListener('focus', focus);
			window.removeEventListener(ACCOUNTS_CHANGED, focus);
		};
	});

	const personOf = (r: AccountRow): PersonView => ({
		id: r.personId,
		name: r.name,
		firstName: r.name,
		slot: r.slot,
		here: false,
		away: false,
		isHost: r.isHostNow,
		joinedAt: r.lastSeen,
		sungTonight: 0
	});

	// Admin power: on asks first, off goes at once. What happened is said under the list.
	let asking = $state<AccountRow | null>(null);
	let busy = $state<string | null>(null);
	let said = $state<string | null>(null);
	const canGive = $derived(data.via === 'key');
	async function setAdmin(r: AccountRow, on: boolean): Promise<void> {
		asking = null;
		busy = r.personId;
		said = null;
		const res = await adminRequest<{ admin: boolean; signedOutPhones: number }>(
			`/api/admin/accounts/${encodeURIComponent(r.personId)}/admin`,
			{ method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on }) },
			lost,
			HERE
		);
		busy = null;
		if (!res.ok) {
			said = res.code === 'forbidden' ? p.needsKey : p.failed;
			return;
		}
		rows = (rows ?? []).map((x) => (x.personId === r.personId ? { ...x, admin: res.data.admin } : x));
		said = res.data.admin ? p.on(r.name) : p.off(r.name);
	}
</script>

<AdminPage
	title={k.title}
	sub={rows?.length ? k.sub(rows.length) : undefined}
	back={{ href: resolve('/admin/more'), label: t.admin.more.title }}
>
	{#if failed && !rows}
		<p role="alert">{k.loadError} <Button variant="quiet" size="mini" onclick={() => void load()}>{k.retry}</Button></p>
	{:else if !rows}
		<ul class="rows" aria-busy="true">
			{#each { length: 6 }, i (i)}<li><Skeleton class="sk" /></li>{/each}
		</ul>
	{:else if !rows.length}
		<p class="empty">{k.empty}</p>
	{:else}
		<ul class="rows" data-region="accounts">
			{#each rows as r (r.personId)}
				<li data-account={r.personId}>
					<a class="open" href={resolve('/admin/accounts/[personId]', { personId: r.personId })}>
						<span class="who">
							<!-- The tag inside the chip, after the name, as the lean prototype's `chip(id, tags)`. -->
							<SingerChip person={personOf(r)} size="md" showHost={r.isHostNow}
								>{#if r.admin}<b class="hl">{k.label.admin}</b>{/if}</SingerChip
							>
						</span>
						<span class="tx">
							<span class="meta">{k.meta(r.phones, r.hasPassword, agoText(r.lastSeen, now))}</span>
						</span>
						<Back class="chev" aria-hidden="true" />
					</a>
					{#if r.hasPassword}
						<Switch
							checked={r.admin}
							aria-label={p.label(r.name)}
							aria-describedby={!r.admin && !canGive ? 'acc-needs-key' : undefined}
							disabled={busy === r.personId || (!r.admin && !canGive)}
							onCheckedChange={(on) => (on ? (asking = r) : void setAdmin(r, false))}
						/>
					{/if}
				</li>
			{/each}
		</ul>
		{#if !canGive}<p class="note" id="acc-needs-key">{p.needsKey}</p>{/if}
		{#if said}<p class="note" role="status">{said}</p>{/if}
		{#if next}<Button variant="secondary" onclick={() => void load(next)}>{k.more}</Button>{/if}
	{/if}
</AdminPage>

<AlertDialog.Root open={asking !== null} onOpenChange={(open) => !open && (asking = null)}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{asking ? p.title(asking.name) : ''}</AlertDialog.Title>
			<AlertDialog.Description>{asking ? p.body(asking.name) : ''} {p.signsOut}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{p.cancel}</AlertDialog.Cancel>
			<AlertDialog.Action onclick={() => asking && void setAdmin(asking, true)}>
				{asking ? p.yes(asking.name) : ''}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<style>
	/* §3: one list, the prototype's `.list` card of `.item` rows, each a link with its chevron. */
	.rows {
		display: grid;
		margin: 0;
		padding: 0;
		overflow: hidden;
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
		list-style: none;
	}
	li + li {
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	/* admin.css's border-box `.item`: a row's divider is inside its 64 px, not added to it. */
	li + li .open {
		min-height: calc(var(--enc-size-row) - var(--enc-border-hairline));
	}
	li {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		padding-right: var(--enc-space-base);
	}
	/* The chip, then the two meta lines beside it (under it on a phone), then the chevron. */
	.open {
		display: flex;
		flex: 1;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-md);
		min-width: 0;
		min-height: var(--enc-size-row);
		padding: var(--enc-space-sm) 0 var(--enc-space-sm) var(--enc-space-base);
		color: inherit;
		text-decoration: none;
	}
	.open:hover {
		background: var(--enc-color-surface-raised);
	}
	.open > :global(.chev) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		margin-left: auto;
		transform: scaleX(-1);
	}
	.tx {
		display: grid;
		flex: 1 1 calc(var(--enc-size-tile) * 1.4);
		gap: var(--enc-space-3xs);
		min-width: 0;
		font-size: var(--enc-font-size-phone-small);
	}
	.who {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs);
	}
	/* The prototype's `.singer .hl` label. */
	.hl {
		padding: 0 var(--enc-space-2xs);
		border-radius: var(--enc-radius-xs);
		background: var(--enc-color-accent-cheer);
		color: var(--enc-color-text-on-neon);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-min);
		font-weight: var(--enc-font-weight-black);
		letter-spacing: var(--enc-font-tracking-caps);
	}
	.meta,
	.note,
	.empty {
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
	:global(.sk) {
		height: var(--enc-size-row);
	}
</style>
