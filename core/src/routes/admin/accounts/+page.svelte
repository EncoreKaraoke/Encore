<!-- A-17 Accounts (/admin/accounts): every saved account, last seen newest first, 50 a page (D-46), each row a link to
  its A-18, which owns admin power (A-17 §6, #3873). Back is the More hub. -->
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
	import { SEP } from '$lib/copy/sep';
	import type { AccountPage, AccountRow } from '$lib/contract/admin-http';
	import type { PersonView } from '$lib/party/types';
	import { adminRequest } from '$lib/admin/api';
	import { ACCOUNTS_CHANGED } from '$lib/admin/accounts';
	import { agoText } from '$lib/admin/parts/ago';
	import AdminPage from '$lib/admin/parts/AdminPage.svelte';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Skeleton } from '$lib/components/ui/skeleton';

	const k = t.admin.accounts;
	const HERE = '/admin/accounts';
	const fixturesBuilt = typeof __ENCORE_FIXTURES__ !== 'undefined' && __ENCORE_FIXTURES__;
	// ADM-SH-13: the href is `/admin/sign-in?expired=1&next=…`, built by `expiredSignInHref`; Back skips this page.
	// eslint-disable-next-line svelte/no-navigation-without-resolve
	const lost = (href: string) => void goto(href, { replaceState: true });

	let rows = $state<AccountRow[] | null>(null);
	// §5: last seen, newest first, as the server sends them; the fixture's are in admin-data.js's order.
	const byLastSeen = (r: AccountRow[]) => r.toSorted((a, b) => Date.parse(b.lastSeen) - Date.parse(a.lastSeen));
	let next = $state<string | undefined>(undefined);
	let failed = $state(false);
	// The page that failed, so Try again asks for it again: Show more's cursor, or the first page.
	let failedAt = $state<string | undefined>(undefined);
	let now = $state(Date.now());

	// DL-BLD-305: the sub counts every account, not the rows shown so far.
	let total = $state(0);

	async function load(cursor?: string): Promise<void> {
		failed = false;
		const q = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
		const res = await adminRequest<AccountPage>(`/api/admin/accounts${q}`, {}, lost, HERE);
		if (!res.ok) return void ((failed = true), (failedAt = cursor));
		now = Date.now();
		// A fixture build's box (the parity pairs, as A-18's): the real core never saw the prototype's accounts, so its
		// list is theirs.
		if (fixturesBuilt && !cursor && !res.data.items.length && page.url.searchParams.has('at')) {
			const { accountsFixture } = await import('$lib/admin/fixtures');
			rows = byLastSeen(accountsFixture(now, page.url.searchParams.get('at')));
			return void ((total = rows.length), (next = undefined));
		}
		rows = cursor ? [...(rows ?? []), ...res.data.items] : res.data.items;
		total = res.data.total;
		next = res.data.next;
	}
	onMount(() => {
		void load();
		// §7, ADM-SH-19: refetched when the tab shows again, and when A-18's Undo puts an account back.
		const again = () => void load();
		const seen = () => document.visibilityState === 'visible' && again();
		document.addEventListener('visibilitychange', seen);
		window.addEventListener(ACCOUNTS_CHANGED, again);
		return () => {
			document.removeEventListener('visibilitychange', seen);
			window.removeEventListener(ACCOUNTS_CHANGED, again);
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
</script>

<AdminPage
	title={k.title}
	sub={rows?.length ? k.sub(total) : undefined}
	back={{ href: resolve('/admin/more'), label: t.admin.more.title }}
>
	{#if failed && !rows}
		<p role="alert">
			{k.loadError}{SEP}<Button variant="quiet" size="mini" onclick={() => void load()}>{k.retry}</Button>
		</p>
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
				</li>
			{/each}
		</ul>
		<!-- A failed Show more or refetch keeps the rows it has and says so under them. -->
		{#if failed}
			<p role="alert">
				{k.loadError}
				<Button variant="quiet" size="mini" onclick={() => void load(failedAt)}>{k.retry}</Button>
			</p>
		{:else if next}<Button variant="secondary" onclick={() => void load(next)}>{k.more}</Button>{/if}
	{/if}
</AdminPage>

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
	.empty {
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
	:global(.sk) {
		height: var(--enc-size-row);
	}
</style>
