<!-- C-01 §4 host card: who can change things. No host: a dashed hint with Take host (C-22), the hub's one Take host
  (lean rule 5: no Host row under it). You're the host: a green link to Host controls (C-23). Someone else: a lock
  plate naming the locks, the quiet-phone countdown, and Ask. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { SEP } from '$lib/copy/sep';
	import { Button } from '$lib/components/ui/button';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Host from '$lib/components/enc/icons/Host.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import People from '$lib/components/enc/icons/People.svelte';
	import type { HostCardView } from './hub';

	interface Props {
		view: HostCardView;
		ontake: () => void;
		onask: () => void;
	}
	let { view, ontake, onask }: Props = $props();
	const c = t.room.hostCard;
</script>

{#if view.kind === 'me'}
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- shortcut: /room/host is C-23's route (#2066), not on main yet, so resolve() cannot type it. -->
	<a class="hcard me" href="/room/host" data-region="host-card">
		<Host aria-hidden="true" class="ic" />
		<span class="txt"><strong>{t.host.take.youTitle}</strong><small>{view.line}</small></span>
		<Back aria-hidden="true" class="chev" />
	</a>
{:else if view.kind === 'other'}
	<div class="hcard other" role="status" data-region="host-card">
		<Lock aria-hidden="true" class="ic" />
		<p class="txt"><strong>{view.title}</strong> {view.quiet ? `${view.quiet}${SEP}` : ''}{view.line}</p>
		<Button variant="secondary" size="mini" onclick={onask}>{t.host.ask(view.name)}</Button>
	</div>
{:else}
	<div class="hcard none" data-region="host-card">
		<People aria-hidden="true" class="ic" />
		<p class="txt"><strong>{c.noneTitle}</strong></p>
		<Button variant="secondary" size="mini" onclick={ontake}>{t.host.take.yes}</Button>
	</div>
{/if}

<style>
	/* `hcard`, the prototype's name: the old app's global `.card` (app.css) would lay its surface under the hint. */
	.hcard {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-sm) var(--enc-space-md);
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	.hcard :global(.ic) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	.txt {
		/* The button sits on the right, and wraps under the text at p320 and 130 % (C-01 §3). */
		flex: 1 1 calc(var(--enc-size-phone) * 0.4);
		min-width: 0;
		margin: 0;
	}
	strong {
		color: var(--enc-color-text-primary);
	}
	/* The prototype's `.hint`: `sm` between the icon, the text and the button. */
	.none {
		gap: var(--enc-space-sm);
		padding: var(--enc-space-sm) var(--enc-space-md);
		border: var(--enc-border-line) dashed var(--enc-color-border-strong);
		border-radius: var(--enc-radius-sm);
	}
	.none :global(.ic) {
		color: var(--enc-color-accent-add);
	}
	.hcard > :global(button) {
		flex: none;
		margin-left: auto;
	}
	/* The lock plate: the name on its own line over the locks, in body type, the icon at the first line (C-01 §4). */
	.other {
		/* The prototype's `.lockplate`, `sm` apart as the hint. */
		gap: var(--enc-space-sm);
		align-items: flex-start;
		font-size: var(--enc-font-size-phone-body);
		padding: var(--enc-space-md);
		border: var(--enc-border-line) dashed var(--enc-color-accent-cheer);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-base);
	}
	.other :global(.ic) {
		margin-top: var(--enc-space-3xs);
		color: var(--enc-color-accent-cheer);
	}
	.other .txt {
		display: grid;
		gap: var(--enc-space-3xs);
	}
	/* The prototype's `.ctl-next`: the title in body type, the line under it small and secondary. */
	.me {
		flex-wrap: nowrap;
		color: var(--enc-color-text-primary);
		font-size: var(--enc-font-size-phone-body);
		min-height: var(--enc-size-row);
		padding: var(--enc-space-md);
		border: var(--enc-border-line) solid var(--enc-color-status-ok-fg);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-status-ok-plate);
		text-decoration: none;
	}
	.me :global(.ic) {
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		color: var(--enc-color-status-ok-fg);
	}
	.me .txt {
		display: grid;
	}
	.me small {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	.me :global(.chev) {
		flex: none;
		color: var(--enc-color-text-secondary);
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		transform: scaleX(-1);
	}
	/* C-01 §3: in the split view the no-host card is plain text. */
	@container main (min-width: 55em) {
		.none {
			border: 0;
			padding-inline: 0;
		}
	}
</style>
