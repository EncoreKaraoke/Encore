<!-- Server admin: songs and accounts, host only. Every delete waits out an Undo window. docs/FRONTEND.md#admin -->
<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import PageHeader from '$lib/ui/PageHeader.svelte';
	import * as Item from '$lib/components/ui/item';
	import * as Alert from '$lib/components/ui/alert';
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import * as Empty from '$lib/components/ui/empty';
	import { Button } from '$lib/components/ui/button';
	import { NativeSelect } from '$lib/components/ui/native-select';
	import Icon from '$lib/ui/Icon.svelte';
	import { DELETE_UNDO_MS } from '$lib/contract';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy/en-admin';

	interface Account {
		id: string;
		displayName: string;
		color: string;
		phones: number;
		username: string | null;
	}
	let { data }: { data: { accounts: Account[] } } = $props();
	let accounts = $state<Account[]>(untrack(() => data.accounts));

	/* UNDO: the last delete, for as long as the server holds it. One at a time; a new delete replaces the offer. */
	let undoable = $state<{ label: string; undo: () => Promise<boolean> } | null>(null);
	let undoTimer: ReturnType<typeof setTimeout> | undefined;
	function offerUndo(label: string, undo: () => Promise<boolean>) {
		clearTimeout(undoTimer);
		undoable = { label, undo };
		undoTimer = setTimeout(() => (undoable = null), DELETE_UNDO_MS);
	}
	async function runUndo() {
		const offer = undoable;
		undoable = null;
		clearTimeout(undoTimer);
		if (offer && !(await offer.undo())) notice = 'Too late to undo.';
	}

	let deletingAccount = $state<Account | null>(null);
	async function deleteAccount(person: Account) {
		deletingAccount = null;
		notice = null;
		const index = accounts.findIndex((a) => a.id === person.id);
		const res = await fetch(`/api/admin/accounts/${encodeURIComponent(person.id)}`, { method: 'DELETE' }).catch(
			() => null
		);
		if (!res?.ok) {
			notice = `Could not delete ${person.displayName}.`;
			return;
		}
		// shim: legacy-adapter. D-46: the delete answers a signed `undo` that its Undo sends back; A-17's switch PR
		// replaces this screen.
		const undo = ((await res.json().catch(() => null)) as { data?: { undo?: string } } | null)?.data?.undo;
		accounts = accounts.filter((a) => a.id !== person.id);
		offerUndo(`Deleted ${person.displayName}.`, async () => {
			const back = await fetch(`/api/admin/accounts/${encodeURIComponent(person.id)}/undo`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ undo })
			}).catch(() => null);
			if (back?.ok) accounts = [...accounts.slice(0, index), person, ...accounts.slice(index)];
			return !!back?.ok;
		});
	}

	let merging = $state<Account | null>(null);
	let mergeInto = $state('');
	async function merge(from: Account) {
		const into = accounts.find((a) => a.id === mergeInto);
		merging = null;
		notice = null;
		if (!into) return;
		// shim: legacy-adapter. D-03 paths; A-17's switch PR replaces this screen.
		const res = await fetch(`/api/admin/accounts/${encodeURIComponent(from.id)}/merge`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ into: into.id })
		}).catch(() => null);
		if (!res?.ok) {
			notice = 'Could not merge.';
			return;
		}
		accounts = accounts
			.filter((a) => a.id !== from.id)
			.map((a) =>
				a.id === into.id ? { ...a, phones: a.phones + from.phones, username: a.username ?? from.username } : a
			);
		notice = `Merged ${from.displayName} into ${into.displayName}.`;
	}

	/* Reset phones: the account stays and its phones go at once (#2547); one line if the server refuses (tenet 1). */
	let resettingPhones = $state<Account | null>(null);
	async function resetPhones(person: Account) {
		resettingPhones = null;
		notice = null;
		const before = accounts;
		accounts = accounts.map((a) => (a.id === person.id ? { ...a, phones: 0 } : a));
		const res = await fetch(`/api/admin/accounts/${encodeURIComponent(person.id)}/sign-out-phones`, {
			method: 'POST'
		}).catch(() => null);
		if (res?.ok) return;
		accounts = before;
		notice = `Could not reset ${person.displayName}'s phones.`;
	}

	/* Reset password (proposal 30 v2, PR 5): a one-time code the host reads out; it lives only in this dialog. */
	let resetCode = $state<{ name: string; code: string } | null>(null);
	async function issueCode(person: Account) {
		notice = null;
		const res = await fetch(`/api/admin/accounts/${encodeURIComponent(person.id)}/reset-code`, {
			method: 'POST'
		}).catch(() => null);
		// shim: legacy-adapter. D-46 answers ApiOk<{ code, expiresAt }>.
		const body = res?.ok ? ((await res.json().catch(() => null)) as { data?: { code?: string } } | null) : null;
		if (body?.data?.code) resetCode = { name: person.displayName, code: body.data.code };
		else notice = `Could not make a reset code for ${person.displayName}.`;
	}

	interface LibrarySong {
		id: string;
		title: string;
		artist?: string;
	}

	let songs = $state<LibrarySong[]>([]);
	let loading = $state(true);
	let failed = $state(false);
	let confirmingId = $state<string | null>(null);
	let deletingId = $state<string | null>(null);
	let notice = $state<string | null>(null);

	async function load() {
		loading = true;
		failed = false;
		try {
			const res = await fetch('/api/library');
			if (!res.ok) throw new Error('load failed');
			const body = await res.json();
			// Narrowed to the three fields this screen renders, so a catalog field cannot leak onto an operator surface.
			songs = (body.library ?? []).map((media: LibrarySong) => ({
				id: media.id,
				title: media.title,
				artist: media.artist
			}));
		} catch {
			failed = true;
		} finally {
			loading = false;
		}
	}

	onMount(load);

	/* FOCUS IS PLACED, NOT LEFT TO FALL. Arming unmounts the focused Delete button and mounts three different nodes, so
	   focus dropped to `<body>` — on an unrecoverable action, meaning a keyboard operator pressed Enter and then had to
	   Tab from the top of the document to reach "Yes, delete". Cancelling did the same in reverse. `tick()` first,
	   because the node to focus does not exist until the keyed block has been patched. */
	/** The armed row's confirm button, so focus can be PLACED on it rather than left to fall to `<body>`. */
	let confirmEl = $state<HTMLElement | null>(null);
	/** Every row's own Delete button, by song id. A single captured node does NOT work here: arming DESTROYS the button
	    that was clicked, so `.focus()` on the captured reference ran against a detached element and focus fell to
	    `<body>`. The `{#each}` is keyed on `song.id`, so each entry nulls on unmount and re-populates with the FRESH
	    node when the row disarms — which is why the map must be read after the patch, never captured before it.
	    Bound through a GETTER/SETTER pair rather than `bind:ref={armRefs[song.id]}`: a plain member bind reads
	    `undefined` on the first render and `Button` declares `ref = $bindable(null)`, so Svelte threw
	    props_invalid_value and the page never got past "Loading library…". Measured. */
	let armRefs: Record<string, HTMLElement | null> = $state({});
	/** The live-region wrapper, as the focus target of last resort: deleting the only song leaves no row to return to. */
	let noticeEl = $state<HTMLElement | null>(null);

	async function askDelete(id: string) {
		notice = null;
		confirmingId = id;
		await tick();
		confirmEl?.focus();
	}

	async function cancelDelete() {
		const id = confirmingId;
		confirmingId = null;
		await tick();
		// Back to the control that opened the prompt — the row's own Delete button, freshly re-mounted by the line above.
		if (id) armRefs[id]?.focus();
	}

	async function confirmDelete(song: LibrarySong) {
		deletingId = song.id;
		// The row's place in the list, read BEFORE the delete: on a long library, dropping the operator at the top
		// costs them their position.
		const index = songs.findIndex((s) => s.id === song.id);
		let deleted = false;
		// NO early `return` and no `finally`: a `return` inside the try skips everything after the block, which is where
		// focus gets placed — measured, as focus falling to `<body>` on the failure path only.
		try {
			// The library's own delete: it waits out the Undo window, and refuses a queued or kept song.
			// shim: legacy-adapter. D-46's DELETE answers an `undo` and refuses with `detail.reason`; A-11's switch PR
			// replaces this screen.
			const at = `/api/admin/library/${encodeURIComponent(song.id)}`;
			const res = await fetch(at, { method: 'DELETE' });
			if (res.ok) {
				const undo = ((await res.json().catch(() => ({}))) as { data?: { undo?: string } }).data?.undo;
				// Drop it locally at once; the broadcast reconciles every other surface.
				songs = songs.filter((s) => s.id !== song.id);
				deleted = true;
				offerUndo(`Deleted "${song.title}".`, async () => {
					const back = await fetch(`${at}/restore`, {
						method: 'POST',
						headers: { 'content-type': 'application/json' },
						body: JSON.stringify({ undo })
					}).catch(() => null);
					if (back?.ok) songs = [...songs.slice(0, index), song, ...songs.slice(index)];
					return !!back?.ok;
				});
			} else {
				const body = await res.json().catch(() => ({}));
				const why =
					(
						{
							kept: 'this song is kept; turn Keep off first',
							queued: "it's in tonight's queue; delete it after its turn"
						} as Record<string, string>
					)[body.detail?.reason] ?? body.detail?.message;
				notice = why ? `Could not delete: ${why}` : 'Could not delete that song.';
			}
		} catch {
			notice = 'Could not delete that song.';
		}
		deletingId = null;
		// A FAILED DELETE STAYS ARMED. Disarming on both outcomes made a failure look like a cancellation, and the
		// retry then cost re-arming the row; the notice beside it says what went wrong.
		if (deleted) confirmingId = null;
		await tick();
		if (!deleted) {
			confirmEl?.focus();
			return;
		}
		// Whatever row took the deleted one's index, or the new last row if it was the last.
		const next = songs[index] ?? songs[index - 1];
		if (next) armRefs[next.id]?.focus();
		else noticeEl?.focus();
	}
</script>

<!-- Escape cancels the armed prompt: it is an ad-hoc modal-in-a-row rather than a bits-ui dialog, so it inherits no
	 dismissal behaviour, and /admin has no other Escape consumer for this to steal from. It must NOT fire once the
	 DELETE is in flight — that request cannot be called off, and both prompt buttons are already `disabled` in that
	 window, so cancelling there would be a lie. -->
<svelte:window
	onkeydown={(e) => {
		if (e.key === 'Escape' && confirmingId && !deletingId) {
			e.preventDefault();
			void cancelDelete();
		}
	}}
/>

<svelte:head><title>Admin · Encore</title></svelte:head>

<!-- Its door is This machine's Server admin row, so back goes there. -->
<div class="admin-page">
	<PageHeader title="Server admin" icon="gear" back={{ href: '/settings/server', label: 'Back' }} />

	<main class="admin">
		<!-- THE REGION OUTLIVES THE MESSAGE. Mounted with its text already in place, a live region reports nothing — AT
			 announces a CHANGE inside one it was already observing. So the wrapper is unconditional and only the contents
			 swap; `/metrics`, `/metrics/[mediaId]` and `/stats` all state this same rule, and this page was the one that
			 broke it. `role="status"`, and `accent` not `destructive`: a completed action must not interrupt or alarm. -->
		<!-- `tabindex="-1"` so deleting the LAST song has somewhere to put focus: there is no next row to return to, and
			 this wrapper is unconditional, so it outlives the message it holds. -->
		<div bind:this={noticeEl} role="status" aria-live="polite" tabindex="-1">
			{#if undoable}
				<Alert.Root variant="accent">
					<Alert.Title class="undo-row">
						{undoable.label}
						<Button variant="ghost" size="tap" onclick={runUndo}>Undo</Button>
					</Alert.Title>
				</Alert.Root>
			{:else if notice}
				<Alert.Root variant="accent"><Alert.Title>{notice}</Alert.Title></Alert.Root>
			{/if}
		</div>

		<h2 class="section">Accounts</h2>
		<!-- #2096: A-17, where each login's admin power is set, reachable on every box before the phone switch. -->
		<p><a href={resolve('/admin/accounts')}>{t.admin.accounts.adminPowerLink}</a></p>
		{#if accounts.length === 0}
			<p class="muted">No kept people yet.</p>
		{:else}
			<Item.Group class="accounts">
				{#each accounts as person (person.id)}
					<Item.Root variant="outline">
						<Item.Content>
							<Item.Title>
								<span class="dot" style:background={person.color} aria-hidden="true"></span>
								{person.displayName}
							</Item.Title>
							<Item.Description>
								{person.username ?? 'No login'} · {person.phones === 1 ? '1 phone' : `${person.phones} phones`}
							</Item.Description>
						</Item.Content>
						<Item.Actions>
							{#if person.username}
								<Button
									variant="outline"
									aria-label="Reset {person.displayName}'s password"
									onclick={() => issueCode(person)}>Reset password</Button
								>
							{/if}
							<!-- A reset mark (#1468); its name says whose phones it resets. -->
							<Button
								variant="outline"
								size="icon"
								aria-label="Reset {person.displayName}'s phones"
								onclick={() => (resettingPhones = person)}
							>
								<Icon name="restart" />
							</Button>
							{#if accounts.length > 1}
								<Button
									variant="outline"
									aria-label={`Merge ${person.displayName} into someone`}
									onclick={() => {
										merging = person;
										mergeInto = accounts.find((a) => a.id !== person.id)?.id ?? '';
									}}>Merge</Button
								>
							{/if}
							<Button
								variant="outline"
								aria-label={`Delete ${person.displayName}`}
								onclick={() => (deletingAccount = person)}>Delete</Button
							>
						</Item.Actions>
					</Item.Root>
				{/each}
			</Item.Group>
		{/if}

		<AlertDialog.Root open={deletingAccount !== null} onOpenChange={(open) => !open && (deletingAccount = null)}>
			<AlertDialog.Content>
				<AlertDialog.Header>
					<AlertDialog.Title>Delete {deletingAccount?.displayName}?</AlertDialog.Title>
					<AlertDialog.Description>
						Their login, phones, nights and saved songs go after a few seconds, with Undo.
					</AlertDialog.Description>
				</AlertDialog.Header>
				<AlertDialog.Footer>
					<AlertDialog.Cancel variant="ghost">Don't delete</AlertDialog.Cancel>
					<AlertDialog.Action variant="destructive" onclick={() => deletingAccount && deleteAccount(deletingAccount)}>
						Delete
					</AlertDialog.Action>
				</AlertDialog.Footer>
			</AlertDialog.Content>
		</AlertDialog.Root>

		<AlertDialog.Root open={merging !== null} onOpenChange={(open) => !open && (merging = null)}>
			<AlertDialog.Content>
				<AlertDialog.Header>
					<AlertDialog.Title>Merge {merging?.displayName} into</AlertDialog.Title>
				</AlertDialog.Header>
				<NativeSelect aria-label="Merge into" bind:value={mergeInto}>
					{#each accounts.filter((a) => a.id !== merging?.id) as other (other.id)}
						<option value={other.id}>{other.displayName}{other.username ? ` (${other.username})` : ''}</option>
					{/each}
				</NativeSelect>
				<AlertDialog.Footer>
					<AlertDialog.Cancel variant="ghost">Cancel</AlertDialog.Cancel>
					<AlertDialog.Action onclick={() => merging && merge(merging)}>Merge</AlertDialog.Action>
				</AlertDialog.Footer>
			</AlertDialog.Content>
		</AlertDialog.Root>

		<AlertDialog.Root open={resetCode !== null} onOpenChange={(open) => !open && (resetCode = null)}>
			<AlertDialog.Content>
				<AlertDialog.Header>
					<AlertDialog.Title>{resetCode?.name}'s reset code</AlertDialog.Title>
					<AlertDialog.Description>
						<span class="code">{resetCode?.code}</span>
						Works once, for 15 minutes, on Log in → Use a reset code.
					</AlertDialog.Description>
				</AlertDialog.Header>
				<AlertDialog.Footer>
					<AlertDialog.Action onclick={() => (resetCode = null)}>Done</AlertDialog.Action>
				</AlertDialog.Footer>
			</AlertDialog.Content>
		</AlertDialog.Root>

		<AlertDialog.Root open={resettingPhones !== null} onOpenChange={(open) => !open && (resettingPhones = null)}>
			<AlertDialog.Content>
				<AlertDialog.Header>
					<AlertDialog.Title>Sign out {resettingPhones?.displayName}'s phones?</AlertDialog.Title>
				</AlertDialog.Header>
				<AlertDialog.Footer>
					<AlertDialog.Cancel variant="ghost">Don't reset</AlertDialog.Cancel>
					<AlertDialog.Action variant="destructive" onclick={() => resettingPhones && resetPhones(resettingPhones)}>
						Yes, reset
					</AlertDialog.Action>
				</AlertDialog.Footer>
			</AlertDialog.Content>
		</AlertDialog.Root>

		<h2 class="section">Songs</h2>
		<!-- #2893: A-11's seed, the library's Manage tools. -->
		<p><a href={resolve('/admin/library')}>{t.admin.library.all}</a></p>
		{#if loading}
			<p class="muted" role="status">Loading library…</p>
		{:else if failed}
			<!-- role="alert" sits on Empty.Root because it renders a bare div with no role of its own. -->
			<Empty.Root role="alert">
				<Empty.Header>
					<Empty.Description>Could not load the library.</Empty.Description>
				</Empty.Header>
				<Empty.Content>
					<Button variant="link" onclick={load}>Retry</Button>
				</Empty.Content>
			</Empty.Root>
		{:else if songs.length === 0}
			<Empty.Root>
				<Empty.Header>
					<Empty.Description>No processed songs in the library.</Empty.Description>
				</Empty.Header>
			</Empty.Root>
		{:else}
			<Item.Group>
				{#each songs as song (song.id)}
					<Item.Root variant="outline">
						<Item.Content>
							<Item.Title>{song.title}</Item.Title>
							{#if song.artist}<Item.Description>{song.artist}</Item.Description>{/if}
						</Item.Content>
						<Item.Actions>
							<!-- Arming replaces the focused button, so the prompt is role="alert" and each control names its song. -->
							{#if confirmingId === song.id}
								<span class="confirm-q" role="alert">Delete?</span>
								<Button
									bind:ref={confirmEl}
									data-act="confirm-delete"
									variant="destructive"
									disabled={deletingId === song.id}
									aria-label={`Confirm delete ${song.title}`}
									onclick={() => confirmDelete(song)}>{deletingId === song.id ? 'Deleting…' : 'Yes, delete'}</Button
								>
								<Button
									variant="ghost"
									disabled={deletingId === song.id}
									aria-label={`Cancel deleting ${song.title}`}
									onclick={cancelDelete}>Cancel</Button
								>
							{:else}
								<!-- #2822: A-12's seed, the song's Which lyrics and Timing. -->
								<Button
									variant="outline"
									href={resolve('/admin/library/[mediaId]', { mediaId: song.id })}
									aria-label={t.admin.songFix.open(song.title)}>{t.admin.songFix.rowLink}</Button
								>
								<Button
									bind:ref={() => armRefs[song.id] ?? null, (node) => (armRefs[song.id] = node)}
									data-act="arm-delete"
									variant="outline"
									aria-label={`Delete ${song.title}`}
									onclick={() => askDelete(song.id)}>Delete</Button
								>
							{/if}
						</Item.Actions>
					</Item.Root>
				{/each}
			</Item.Group>
		{/if}
	</main>
</div>

<style>
	.admin-page {
		/* Cap the WRAPPER so header and content share one left edge, and keep width:100% — .app-shell is a centred flex
			   column, where a cap alone shrinks from the right instead of re-centring. */
		max-width: var(--measure-grid);
		margin: 0 auto;
		--page-measure: var(--measure-grid);
		width: 100%;
	}
	/* The settings scopes' page shell (`SettingsScope`), so moving between them shifts nothing (#1654). */
	.admin {
		padding: var(--space-md) var(--space-2xl) calc(var(--dock-h, 0px) + 28px);
	}
	.section {
		margin: var(--space-2xl) 0 var(--space-md);
		font-size: var(--ph-text-lg);
		font-weight: 600;
	}
	.dot {
		display: inline-block;
		width: 10px;
		height: 10px;
		margin-inline-end: var(--space-xs);
		border-radius: var(--radius-pill);
	}
	:global(.undo-row) {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-sm);
	}
	.muted {
		/* Dimmed INK is --ink-dim (7.16:1 on --bg). `--muted` is the shadcn SURFACE alias (--card2) and measures 1.24:1 as
			   text — invisible, and `var(--muted, …)` never falls back because it is set. */
		color: var(--ink-dim);
		display: flex;
		align-items: center;
		gap: var(--space-sm);
	}
	.confirm-q {
		font-size: var(--ph-text-sm);
		color: var(--ink-dim);
	}
	/* Up to four actions on an account: at 320 they wrap under the name rather than run past the card. */
	:global(.accounts [data-slot='item']),
	:global(.accounts [data-slot='item-actions']) {
		flex-wrap: wrap;
	}
	:global(.accounts [data-slot='item-content']) {
		flex-basis: 10rem;
	}
	:global(.accounts [data-slot='item-actions']) {
		flex: 1 1 auto;
		justify-content: flex-end;
	}
	/* Read out across a room, so big and spaced. */
	.code {
		display: block;
		margin-block: var(--space-sm);
		font-family: ui-monospace, monospace;
		font-size: var(--ph-text-xl);
		letter-spacing: 0.2em;
		color: var(--ink);
	}
</style>
