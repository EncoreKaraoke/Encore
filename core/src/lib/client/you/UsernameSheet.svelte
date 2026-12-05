<!-- G-32's Username sheet (DL-BLD-42): in the password sheet's place on the same URL, Back returns there. The new
  username and the current password, one `PUT /api/me/password { username, currentPassword }`; errors sit under their
  field. Only reached with a login, so Current password always shows. -->
<script lang="ts">
	import { tick } from 'svelte';
	import { t } from '$lib/copy';
	import type { MeView } from '$lib/contract';
	import { PASSWORD_MAX, USERNAME_MAX } from '$lib/contract/me';
	import { api } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Alert, AlertTitle } from '$lib/components/ui/alert';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import AlertIcon from '$lib/components/enc/icons/Alert.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { refusalOf, usernameOf } from './password';

	let { onclose }: { onclose: () => Promise<void> } = $props();
	const u = t.you.username;
	const online = $derived(party.connection === 'online');

	let username = $state(party.me?.username ?? '');
	let current = $state('');
	let saving = $state(false);
	let userError = $state<'invalid' | 'taken' | null>(null);
	let wrongCurrent = $state(false);
	let limited = $state(false);
	let said = $state('');
	let userEl = $state<HTMLInputElement | null>(null);
	let currentEl = $state<HTMLInputElement | null>(null);

	const focus = async (el: HTMLInputElement | null) => (await tick(), el?.focus());

	async function save(): Promise<void> {
		if (saving || !online) return;
		userError = null;
		wrongCurrent = false;
		limited = false;
		const login = usernameOf(username);
		if (!login) {
			userError = 'invalid';
			return void focus(userEl);
		}
		saving = true;
		const res = await api.put<MeView>('/api/me/password', { username: login, currentPassword: current });
		saving = false;
		if (!res.ok) {
			const why = refusalOf(res.code);
			if (why === 'taken') {
				userError = 'taken';
				return void focus(userEl);
			}
			if (why === 'wrongPassword') {
				wrongCurrent = true;
				current = '';
				return void focus(currentEl);
			}
			if (why === 'rateLimited') limited = true;
			else toast.fail(t.state.couldntSave);
			return;
		}
		party.applyDelta({ type: 'me.patch', patch: res.data });
		await onclose();
		toast.info(u.done, { icon: Check });
	}
</script>

<ResponsiveSheet
	open={true}
	title={u.title}
	size="auto"
	data-ui="enc"
	data-screen="G-32"
	data-region="username-sheet"
	onclose={() => void onclose()}
>
	<form
		id="un-form"
		class="form"
		novalidate
		onsubmit={(e) => {
			e.preventDefault();
			void save();
		}}
	>
		<div class="field">
			<div class="labrow">
				<Label for="unC">{u.label}</Label>
				<span class="count" aria-hidden="true">{u.count([...username].length)}</span>
			</div>
			<Input
				id="unC"
				variant="enc"
				autocomplete="username"
				autocapitalize="none"
				spellcheck={false}
				maxlength={USERNAME_MAX}
				bind:ref={userEl}
				bind:value={username}
				aria-invalid={!!userError || undefined}
				aria-describedby={userError ? 'unCErr' : 'unCHint'}
				readonly={saving}
				oninput={() => (userError = null)}
				onblur={() => (said = u.count([...username].length))}
			/>
			{#if userError}
				<p id="unCErr" class="inline-err">{userError === 'taken' ? u.taken : u.invalid}</p>
			{:else}
				<p id="unCHint" class="help">{u.hint}</p>
			{/if}
		</div>
		<div class="field">
			<Label for="unPw">{u.current}</Label>
			<Input
				id="unPw"
				variant="enc"
				type="password"
				autocomplete="current-password"
				enterkeyhint="done"
				maxlength={PASSWORD_MAX}
				bind:ref={currentEl}
				bind:value={current}
				aria-invalid={wrongCurrent || undefined}
				aria-describedby={wrongCurrent ? 'unPwErr' : undefined}
				readonly={saving}
			/>
			{#if wrongCurrent}<p id="unPwErr" class="inline-err">{u.wrongPassword}</p>{/if}
		</div>
		{#if limited}
			<Alert variant="error" role="alert" data-plate="error"
				><AlertIcon aria-hidden="true" /><AlertTitle>{t.errors.rate_limited}</AlertTitle></Alert
			>
		{/if}
		<span class="vh" aria-live="polite">{said}</span>
	</form>
	{#snippet footer()}
		<Button
			type="submit"
			form="un-form"
			variant="primary"
			size="action"
			block
			loading={saving}
			loadingLabel={t.you.password.saving}
			disabled={!online || saving}
			disabledReason={online ? undefined : t.state.conn.wait}><Check aria-hidden="true" />{u.save}</Button
		>
	{/snippet}
</ResponsiveSheet>

<style>
	.form {
		display: grid;
		gap: var(--enc-space-base);
	}
	.field {
		display: grid;
		gap: var(--enc-space-xs);
	}
	.labrow {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: var(--enc-space-sm);
	}
	.field :global(label) {
		font-weight: var(--enc-font-weight-bold);
		color: var(--enc-color-text-primary);
	}
	.field :global(input) {
		box-sizing: border-box;
		width: 100%;
		min-height: var(--enc-size-action);
		font-size: var(--enc-font-size-phone-title);
	}
	.help,
	.count {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.inline-err {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-status-error-fg);
	}
	.vh {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
</style>
