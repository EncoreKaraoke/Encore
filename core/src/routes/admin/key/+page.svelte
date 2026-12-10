<!-- A-05 Where's my admin key?: where the log line is, a restart for a new key, and a fixed key. Static help, signed
  out (the door) or signed in (the shell, under More). It never has a key: whether the key is fixed comes from its
  server load, so the browser asks no admin API. -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy/en-admin';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import CommandBlock from '$lib/admin/parts/CommandBlock.svelte';

	let { data } = $props();

	const k = t.admin.keyHelp;
	// §5: on a fixed-key box, step 2's sentence gains the fixed-key note, as one more sentence.
	const s2End = $derived(data.fixed ? [k.s2.line[2], k.fixedNote].join(' ') : k.s2.line[2]);
</script>

<svelte:head><title>{k.docTitle}</title></svelte:head>

<div class="page" data-region="admin-key-help">
	<header>
		{#if data.admin.signedIn}
			<a class="back" href={resolve('/admin/access')}><Back aria-hidden="true" />{k.backSignedIn}</a>
		{:else}
			<a class="back" href={resolve('/admin/sign-in')}><Back aria-hidden="true" />{k.backSignedOut}</a>
		{/if}
		<!-- The h1 takes focus on arrival, as AdminPage's does (#5202). -->
		<h1 tabindex="-1" {@attach (el) => el.focus({ preventScroll: true })}>{k.title}</h1>
		<p class="intro">{k.sub}</p>
	</header>

	<section aria-labelledby="key-s1">
		<h2 id="key-s1">{k.s1.title}</h2>
		<div class="card">
			<p>{k.s1.line[0]}<code>{k.s1.line[1]}</code>{k.s1.line[2]}</p>
			<CommandBlock id="key-c1" text={k.s1.cmd} />
			<p>{k.s1.looks}</p>
			<CommandBlock id="key-sample" text={k.s1.sample} copy={false} />
		</div>
	</section>

	<section aria-labelledby="key-s2">
		<h2 id="key-s2">{k.s2.title}</h2>
		<div class="card">
			<CommandBlock id="key-c2" text={k.s2.cmd} />
			<p>
				{k.s2.line[0]}<b>{k.s2.line[1]}</b>{s2End}
			</p>
		</div>
	</section>

	<section aria-labelledby="key-s3">
		<h2 id="key-s3">{k.s3.title}</h2>
		<div class="card">
			<p>{k.s3.line}</p>
			<CommandBlock id="key-c3" text={k.s3.cmd} />
		</div>
	</section>
</div>

<style>
	/* A-05 §3: the head, then three step cards; the page column ≤ 897 px on a laptop. */
	.page {
		display: grid;
		gap: var(--enc-space-xl);
		width: 100%;
		max-width: calc(var(--enc-size-phone) * 2.3);
		min-width: 0;
	}
	header {
		display: grid;
		gap: var(--enc-space-2xs);
	}
	.back {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-2xs);
		justify-self: start;
		min-height: var(--enc-size-tap-min);
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-semibold);
		text-decoration: none;
	}
	.back :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	h1:focus {
		outline: none;
	}
	h1 {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-title);
		line-height: var(--enc-font-line-height-tight);
	}
	h2 {
		margin: 0;
		padding: 0 var(--enc-space-3xs);
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-label);
		font-weight: var(--enc-font-weight-bold);
	}
	/* The prototype's reading measure on every paragraph (admin.css `p`). */
	p {
		margin: 0;
		max-width: var(--enc-size-measure);
	}
	.intro {
		color: var(--enc-color-text-secondary);
	}
	/* Each step is the prototype's `.sect`: its h2 over the step's card. */
	section {
		display: grid;
		gap: var(--enc-space-sm);
		min-width: 0;
	}
	.card {
		display: grid;
		gap: var(--enc-space-md);
		min-width: 0;
		padding: var(--enc-space-base);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
	}
	/* At 320 the steps sit closer, so the first command's Copy is in view at 320 × 640 and 130 % (AT-04) with the text
	   still at its full size; wider, 360 included, the page keeps the prototype's spacing. */
	@media (width < 22.5em) {
		.page {
			gap: var(--enc-space-xs);
		}
		header,
		section {
			gap: var(--enc-space-3xs);
		}
		.card {
			gap: var(--enc-space-xs);
			padding: var(--enc-space-xs) var(--enc-space-sm);
		}
	}
	/* The prototype's `code` (admin.css): small print, whose line box keeps the paragraph's line height. */
	p code {
		font-family: var(--enc-font-family-mono);
		font-size: var(--enc-font-size-phone-small);
		overflow-wrap: anywhere;
	}
</style>
