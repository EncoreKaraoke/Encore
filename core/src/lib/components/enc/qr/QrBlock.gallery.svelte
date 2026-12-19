<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'C14', title: 'QR block', surfaces: ['app'] };
</script>

<script lang="ts">
	// Every phone C14 state (02 C14): a room code, then the C-09 screen code waiting, link copied, added, expired,
	// making a code and the box-problem error. The screen code's lines are C-09's own (`t.room.addScreen`), and its URL
	// is the shape the invite route mints.
	import { t } from '$lib/copy';
	import { QR_WORDS as words } from '$lib/copy/kit';
	import QrBlock from './QrBlock.svelte';

	const a = t.room.addScreen;
	const room = { url: 'http://encore.local/PINE42', code: 'PINE42', address: 'encore.local', words };
	const screen = {
		words,
		url: 'http://encore.local/tv?room=PINE42',
		code: 'TV-2',
		address: 'encore.local/tv',
		caption: a.caption
	};
	const waiting = a.waiting;
	let copied = $state(false);
	let fresh = $state(false);
</script>

<div class="row" data-state="default"><QrBlock {...room} state="default" oncopy={() => {}} /></div>
<div class="row" data-state="waiting">
	<QrBlock {...screen} state={copied ? 'copied' : 'default'} waiting={waiting} oncopy={() => (copied = true)} />
</div>
<div class="row" data-state="copied"><QrBlock {...screen} state="copied" /></div>
<div class="row" data-state="success">
	<QrBlock {...screen} state="success" successLabel={a.on('Kitchen tablet')} />
</div>
<div class="row" data-state="expired">
	<QrBlock {...room} state={fresh ? 'default' : 'expired'} onnewcode={() => (fresh = true)} />
</div>
<div class="row" data-state="loading"><QrBlock {...screen} state="loading" /></div>
<div class="row" data-state="error"><QrBlock {...screen} state="error" /></div>

<style>
	.row {
		margin-block: var(--enc-space-lg);
	}
</style>
