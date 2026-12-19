<!-- T-01 Attract (screens/tv/T-01): the big QR and one fun line, to get the first phone in. Two columns in the safe
  frame: the QR plate, and the sign, the hero, the address, the code and the live line. The holds ("Joined" 2 s, the
  struck old code 4 s) are timeouts, so nothing runs per frame while the screen rests (TVS-25); the hum and the
  spinner are compositor loops. Where the column runs out of room `fitCol` drops the live row, then the address, then the sign. -->
<script lang="ts">
	import type { TvSnapshot } from '$lib/party/tv-view';
	import { t } from '$lib/copy/en-tv';
	import TvQr from '../qr/TvQr.svelte';
	import SignPlate from '../signs/SignPlate.svelte';
	import NeonWord from '../signs/NeonWord.svelte';
	import TvChip from '../chips/TvChip.svelte';
	import HostChip from '../notices/HostChip.svelte';
	import RoomNotice from '../notices/RoomNotice.svelte';
	import { besideHostChip } from '../notices/queue';
	import { tvViews } from '../views';
	import Named from '../Named.svelte';
	import { markName } from '../names';
	import { fitCol, watchFit } from '../fit';
	import { extraOn } from '../extras-guard.svelte';
	import { glowFlicker, warmFlicker } from '../glow-flicker';
	import { arrival, attractCopy, attractState, EXPIRED_MS, JOINED_MS, lit, type AttractState } from './attract';

	let { tv }: { tv: TvSnapshot } = $props();
	const views = tvViews(() => tv);

	// -- The holds: a newcomer while on T-01 (the newest in each batch only), and a code change (D-19). --
	let newcomer = $state<string | null>(null);
	let oldCode = $state<string | null>(null);
	let seenNewest: string[] | undefined;
	let seenCode: string | undefined;
	let joinedTimer: ReturnType<typeof setTimeout> | undefined;
	let codeTimer: ReturnType<typeof setTimeout> | undefined;

	$effect(() => {
		const newest = tv.here.newest;
		const id = arrival(seenNewest, newest);
		if (id) {
			newcomer = id;
			clearTimeout(joinedTimer);
			joinedTimer = setTimeout(() => (newcomer = null), JOINED_MS);
		}
		seenNewest = newest.map((p) => p.singerId);
	});
	$effect(() => {
		const code = tv.room.code;
		if (seenCode !== undefined && code !== seenCode) {
			oldCode = tv.room.previousCode ?? seenCode;
			clearTimeout(codeTimer);
			codeTimer = setTimeout(() => (oldCode = null), EXPIRED_MS);
		}
		seenCode = code;
	});
	$effect(() => () => {
		clearTimeout(joinedTimer);
		clearTimeout(codeTimer);
	});

	const mode: AttractState = $derived(attractState(tv, { newcomer, oldCode }));
	// TVS-12: each name in the live line is its own <bdi> (`Named`).
	const copy = $derived(attractCopy(tv, mode, markName));
	const open = $derived(lit(mode));
	const QR_STATE = {
		default: 'default',
		joined: 'success',
		waiting: 'waiting',
		expired: 'expired',
		full: 'full'
	} as const;
	const arriving = $derived(mode === 'joined' ? views.person(newcomer ?? undefined) : null);
	// D-48 `glow-flicker` (T-01 §Extras): the Joined plate and the newcomer's chip flicker as they light; base, lit and still.
	const flicker = $derived(extraOn(tv.extras, 'glow-flicker'));
	$effect(() => warmFlicker(flicker));
	const host = $derived(views.host);
	// DL-BLD-89: the host chip is beside the notice, so the host's own notice of what it says is left out.
	const notices = $derived(besideHostChip(views.notices, host, tv.here.host?.locks ?? []));

	// -- TVS-14: the hero, the code and the QR always stay. --
	let col = $state<HTMLElement>();
	let sign = $state<HTMLElement>();
	let hero = $state<HTMLElement>();
	let address = $state<HTMLElement>();
	let code = $state<HTMLElement>();
	let live = $state<HTMLElement>();
	let chip = $state<HTMLElement>();
	let fit: ReturnType<typeof watchFit> | undefined;
	$effect(() => {
		if (!col || !sign || !hero || !address || !code || !live) return;
		const [c, s, h, a, k, l] = [col, sign, hero, address, code, live];
		// The newcomer chip, while it shows, takes its room like the hero and the code: the others give way.
		fit = watchFit(c, () => fitCol(c, { items: chip ? [h, k, chip] : [h, k], dropOrder: [l, a, s] }));
		return () => fit?.stop();
	});
	// A change of state or words is a change of what fits.
	$effect(() => {
		void [mode, copy.hero, copy.live, copy.address, arriving];
		fit?.refit();
	});
</script>

<div class="attract" data-state={mode} data-host={host ? '' : undefined}>
	<div class="mount" {@attach glowFlicker(flicker && mode === 'joined', {})}>
		<TvQr svg={tv.room.qrSvg} code={tv.room.code} size="tv-attract" state={QR_STATE[mode]} />
	</div>
	<div class="copy" bind:this={col}>
		<!-- Full has no sign: the hero says it (#4830). -->
		<div bind:this={sign}>
			{#if mode !== 'full'}<SignPlate word="open" lit={open} />{/if}
		</div>
		<h1 class="hero" bind:this={hero}>
			<NeonWord text={copy.hero} size="sign" glow="cyan" halo="plate" hum={open} dim={!open} />
		</h1>
		<p class="address" bind:this={address}>{copy.address[0]}<b>{copy.address[1]}</b>{copy.address[2]}</p>
		<p class="code" bind:this={code} data-tv-code={tv.room.code} data-dim={open ? undefined : ''}>
			{#if oldCode}<s>{t.tv.code(oldCode)}</s>{:else}{t.tv.code(tv.room.code)}{/if}
		</p>
		<!-- TVS-17: a live room notice takes the live row's place for its 5 s. -->
		<div bind:this={live}>
			<RoomNotice notices={notices}>
				<p class="live">
					{#if open}
						<span class="dot" aria-hidden="true"></span>
					{:else}
						<span class="spin" aria-hidden="true"></span>
					{/if}
					<span class="line"><Named text={copy.live} /></span>
				</p>
			</RoomNotice>
		</div>
		{#if arriving}<div class="arriving" bind:this={chip} {@attach glowFlicker(flicker)}>
				<TvChip person={arriving} size="md" arriving />
			</div>{/if}
	</div>
	{#if host}
		<div class="host"><HostChip host={host} locks={tv.here.host?.locks ?? []} /></div>
	{/if}
</div>

<style>
	/* T-01 §3: the plate column, then the copy column, 48 apart, centred in the safe frame. */
	.attract {
		display: grid;
		grid-template-columns: min(18rem, 30vw) minmax(0, 1fr);
		grid-template-rows: minmax(0, 1fr);
		column-gap: var(--enc-space-3xl);
		align-items: center;
		block-size: 100%;
	}
	/* Two mounting clips, 16 px circles, their centres 18 % in from each side and 11 px above the plate. */
	.mount {
		position: relative;
	}
	.mount::before,
	.mount::after {
		content: '';
		position: absolute;
		inset-block-start: calc(-0.6875rem - 0.5rem);
		inline-size: 1rem;
		block-size: 1rem;
		border-radius: var(--enc-radius-tv-pill);
		background: var(--enc-color-border-strong);
	}
	.mount::before {
		inset-inline-start: calc(18% - 0.5rem);
	}
	.mount::after {
		inset-inline-end: calc(18% - 0.5rem);
	}
	/* A fixed height (the grid's one row), so `fitCol` has a column to fit; its hidden rows take no room. */
	.copy {
		display: flex;
		flex-direction: column;
		justify-content: center;
		align-items: flex-start;
		gap: var(--enc-space-base);
		block-size: 100%;
		min-inline-size: 0;
	}
	/* The host chip sits in the frame's bottom-right corner: the column, still centred, keeps clear of its row. */
	[data-host] .copy {
		block-size: calc(100% - 2 * var(--enc-space-2xl));
	}
	.copy > :global([hidden]) {
		display: none;
	}
	.hero {
		margin: 0;
		font: inherit;
		text-wrap: balance;
	}
	.address {
		margin: 0;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-name);
	}
	.address b {
		color: var(--enc-color-text-primary);
		/* DL-BLD-87 (#3860): never broken inside; the line wraps before it. */
		white-space: nowrap;
	}
	.code {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-tv960-lyric);
		font-weight: var(--enc-font-weight-black);
		font-variant-numeric: tabular-nums;
		letter-spacing: var(--enc-font-tracking-caps);
		line-height: var(--enc-font-line-height-tight);
	}
	.code[data-dim] {
		color: var(--enc-color-text-dim);
	}
	.code s {
		text-decoration-thickness: var(--enc-border-tv-tube-pressed);
	}
	.live {
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		margin: 0;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-body);
	}
	.line {
		overflow-wrap: anywhere;
	}
	.dot {
		flex: none;
		inline-size: var(--enc-space-xs);
		block-size: var(--enc-space-xs);
		border-radius: var(--enc-radius-tv-pill);
		background: var(--enc-phase-accent);
	}
	.spin {
		flex: none;
		inline-size: 1.5rem;
		block-size: 1.5rem;
		border: var(--enc-border-tv-tube-pressed) solid var(--enc-color-border-subtle);
		border-block-start-color: var(--enc-phase-accent);
		border-radius: var(--enc-radius-tv-pill);
	}
	@media (prefers-reduced-motion: no-preference) {
		.spin {
			animation: spin var(--enc-motion-duration-spin) linear infinite;
		}
	}
	@keyframes spin {
		to {
			transform: rotate(1turn);
		}
	}
	/* TVS-20: the host chip at the safe frame's bottom-right corner. */
	.host {
		position: absolute;
		inset-inline-end: 0;
		inset-block-end: 0;
	}
</style>
