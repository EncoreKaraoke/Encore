<!-- G-02 Join: room code (D-19, D-33). Type the 6-character code from the TV; Find the party looks it up and opens
  `/join/{code}`, where G-01 or S-11 says what's there. A wrong or changed code leaves a plate under the boxes, and the
  next edit clears it. Completing the code does not submit (§6). Another tab joining sends this one home (#996). -->
<script module lang="ts">
	// vite.config.ts `define`: true in dev and fixture builds only.
	declare const __ENCORE_FIXTURES__: boolean | undefined;
</script>

<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { afterNavigate, goto, invalidateAll } from '$app/navigation';
	import { onSessionChange } from '$lib/session-channel';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Alert, AlertDescription, AlertTitle } from '$lib/components/ui/alert';
	import AlertIcon from '$lib/components/enc/icons/Alert.svelte';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import CodeInput from '$lib/client/join/CodeInput.svelte';
	import { CODE_LENGTH } from '$lib/client/join/code';
	import { withJoinNext } from '$lib/join-next';
	import { hasAppEntryBefore, noteEntry } from '$lib/client/shell/back';
	import { findParty, fixturePlate, type FindOutcome } from '$lib/client/join/find';
	import { setSaidElsewhere } from '$lib/components/enc/said-elsewhere';
	import { dismissInfo } from '$lib/components/enc/toast/toast';

	type Plate = Exclude<FindOutcome, 'go'>;

	let value = $state('');
	let checking = $state(false);
	// The plate a failed Find left, and the code it was for: the next edit clears it (§6).
	let plate = $state<{ kind: Plate; for: string } | null>(null);
	const shown = $derived(plate && plate.for === value ? plate.kind : null);
	// §3: Back only when the entry before is the app's own (#4917): a replace onto this page leaves none.
	let canBack = $state(false);
	afterNavigate((nav) => {
		noteEntry(nav);
		canBack = hasAppEntryBefore();
	});

	// #5195: after Leave, Back goes to the room just left (its G-01), not to a room page the guard bounces to /join.
	const left = $derived(page.state.left);
	function back(): void {
		if (!left) return history.back();
		// "You left the room" is done with: on G-01 it would sit over the name field.
		dismissInfo();
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve()'s path plus the encoded code
		void goto(`${resolve('/join')}/${encodeURIComponent(left)}`, { replaceState: true });
	}
	// The six "ABCD 12" boxes show what a whole code is, so "Type the whole code" is the button's described-by only.
	setSaidElsewhere(() => t.join.code.needCode);

	const offline = $derived(party.connection === 'offline' || party.connection === 'reconnecting');
	const complete = $derived(value.length === CODE_LENGTH);

	let field = $state<HTMLElement>();
	const input = () => field?.querySelector<HTMLInputElement>('input');

	onMount(() => {
		// D-32 `?state=code-wrong` / `code-expired`: the plate as a failed Find leaves it. The boxes stay empty for a
		// changed code, so an old code is never shown (§5).
		const fixture = typeof __ENCORE_FIXTURES__ !== 'undefined' && __ENCORE_FIXTURES__ ? fixturePlate(page.url) : null;
		if (fixture) plate = { kind: fixture, for: '' };
		input()?.focus();
		// #996: another tab of this phone joined, so AR-31's guard sends this one home as that singer; a tab a frozen
		// browser never told asks when it comes to the front.
		const ask = () => void invalidateAll();
		const onVisible = () => document.visibilityState === 'visible' && ask();
		document.addEventListener('visibilitychange', onVisible);
		const stop = onSessionChange(ask);
		return () => {
			stop();
			document.removeEventListener('visibilitychange', onVisible);
		};
	});

	async function find(e?: SubmitEvent): Promise<void> {
		e?.preventDefault();
		if (!complete || checking || offline) return;
		const code = value;
		checking = true;
		const outcome = await findParty(code).catch(() => null);
		checking = false;
		// A network failure: the S-01 banner says so.
		if (outcome === null) return;
		// #2947: where a bounced visitor was going rides on to G-01, checked again there.
		if (outcome === 'go') {
			const to = withJoinNext(`${resolve('/join')}/${encodeURIComponent(code)}`, page.url.searchParams.get('next'));
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve()'s path plus a checked `?next=`
			return void goto(to);
		}
		plate = { kind: outcome, for: code };
		await tick();
		const el = input();
		el?.focus();
		el?.setSelectionRange(code.length, code.length);
	}

	// Deviation: a 500 is a plate here, not S-02's page, so the typed code is kept for a retry.
	const plates: Record<Plate, { title: string; body?: string }> = {
		wrong: { title: t.join.code.wrongTitle, body: t.join.code.wrongBody },
		expired: { title: t.join.code.expiredTitle, body: t.join.code.expiredBody },
		rate: { title: t.errors.rate_limited },
		error: { title: t.state.error.title, body: t.state.error.bodyNoPlace }
	};
</script>

<main data-region="moment" data-screen="G-02" class="g02">
	<form class="col" onsubmit={find} novalidate>
		<div class="top" data-region="moment-head">
			<div class="row">
				{#if left || canBack}
					<Button variant="secondary" size="icon" aria-label={t.join.code.back} onclick={back}
						><Back aria-hidden="true" /></Button
					>
				{/if}
				<h1 class="title">{t.join.code.title}</h1>
			</div>
		</div>

		<!-- Less text (owner): no visible "Room code" over the boxes, which the heading already says; the boxes keep it as
		  their accessible name, and "ABCD 12" shows the format (R5-04). -->
		<div class="field" data-region="code-form" bind:this={field}>
			<CodeInput
				bind:value={value}
				invalid={!!shown}
				describedBy={shown ? 'code-err' : undefined}
				placeholder={t.join.code.placeholder}
				readonly={checking}
				oncomplete={() => {}}
			/>
			{#if shown}
				<Alert variant="error" role="alert" id="code-err" data-plate={shown}>
					{#if shown === 'expired'}<Clock aria-hidden="true" />{:else}<AlertIcon aria-hidden="true" />{/if}
					<AlertTitle>{plates[shown].title}</AlertTitle>
					{#if plates[shown].body}<AlertDescription>{plates[shown].body}</AlertDescription>{/if}
				</Alert>
			{/if}
		</div>

		<div class="go" data-region="moment-actions">
			<Button
				type="submit"
				variant="primary"
				size="action"
				block
				loading={checking}
				loadingLabel={t.join.code.cta}
				disabled={!complete || checking}
				disabledReason={complete ? undefined : t.join.code.needCode}
				offline={offline}><Check aria-hidden="true" />{t.join.code.cta}</Button
			>
		</div>
	</form>
</main>

<style>
	.g02 {
		box-sizing: border-box;
		min-height: 100dvh;
		display: flex;
		width: 100%;
	}
	/* §3: the column; 1.3 phone columns at most from the tablet up, centred both ways from wide. */
	.col {
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-lg);
		width: 100%;
		padding: var(--enc-space-xs) var(--enc-space-base) var(--enc-space-xl);
	}
	@media (min-width: 37.5em) {
		.col {
			/* The prototype's `--colw` is the content's width, so the column adds its own insets to it. */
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
	/* The prototype's head row, lead and field are the page's `lg` apart. */
	.top {
		display: grid;
		gap: var(--enc-space-lg);
	}
	.row {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
	}
	.title {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-title);
		line-height: var(--enc-font-line-height-tight);
	}
	.field {
		display: grid;
		gap: var(--enc-space-sm);
	}
	/* #5194: the moment's toast ("You left the room") goes below the boxes, which sit right under the top row. */
	:global(html:has(.g02)) {
		--enc-toast-drop: calc(var(--enc-space-lg) + var(--enc-size-tap));
	}
	/* Its full height (the button, and the reason line under it) from the first paint: a slow phone can paint before
	   the reason is parsed, and the bottom-pinned block would grow upwards when it lands, a layout shift. */
	.go {
		margin-top: auto;
		display: grid;
		align-content: start;
		min-height: calc(
			var(--enc-size-action) + var(--enc-space-sm) + var(--enc-font-size-phone-small) * var(--enc-font-line-height-body)
		);
		gap: var(--enc-space-sm);
		/* The reason under the held button is centred, as the prototype's `.reason`. */
		text-align: center;
	}
</style>
