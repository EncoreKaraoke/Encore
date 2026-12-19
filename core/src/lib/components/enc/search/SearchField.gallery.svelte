<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'C5', title: 'Search field and code input', surfaces: ['app'] };
</script>

<script lang="ts">
	// Every C5 state (02 C5): the door, the empty field, typing with the clear ×, a labelled field, the password field
	// with no clear, an invalid field, then the code boxes empty, part-typed, full and invalid. The label and the two
	// error lines are sample strings: each screen passes its own copy key.
	import CodeInput from '$lib/client/join/CodeInput.svelte';
	import { Q_MAX } from '$lib/client/search/query.svelte';
	import { Alert, AlertDescription, AlertTitle } from '$lib/components/ui/alert';
	import AlertIcon from '../icons/Alert.svelte';
	import { t } from '$lib/copy';
	import SearchField from './SearchField.svelte';

	const noop = () => {};
	// The words every screen passes; the door and the password fields set their own placeholder after them.
	const words = { placeholder: t.search.placeholder, clearLabel: t.search.clear };
	const sample = { find: 'Find a song', key: 'Admin key', wrongKey: "That key doesn't match." };
	let typing = $state('valer');
	let empty = $state('');
	let code = $state('');
	let part = $state('PIN');
	let full = $state('PINE42');
	let wrong = $state('PINE41');
</script>

<!-- G-05's door says "Search" (Discover passes its own placeholder). -->
<div class="row" data-state="door">
	<SearchField {...words} value="" mode="door" placeholder={t.browse.search} oninput={noop} onclear={noop} />
</div>
<!-- As G-06 passes it: a search input, capped at the query's length. -->
<div class="row" data-state="empty">
	<SearchField
		{...words}
		bind:value={empty}
		mode="field"
		type="search"
		maxlength={Q_MAX}
		oninput={noop}
		onclear={noop}
	/>
</div>
<div class="row" data-state="typing">
	<SearchField
		{...words}
		bind:value={typing}
		mode="field"
		type="search"
		maxlength={Q_MAX}
		oninput={noop}
		onclear={noop}
	/>
</div>
<div class="row" data-state="labelled">
	<SearchField {...words} value="" mode="field" label={sample.find} oninput={noop} onclear={noop} />
</div>
<div class="row" data-state="password">
	<SearchField
		{...words}
		value="hunter22"
		mode="field"
		type="password"
		clearable={false}
		label={sample.key}
		placeholder=""
		oninput={noop}
		onclear={noop}
	/>
</div>
<div class="row" data-state="invalid">
	<SearchField
		{...words}
		value="x"
		mode="field"
		invalid
		describedBy="c5-err"
		label={sample.key}
		type="password"
		clearable={false}
		placeholder=""
		oninput={noop}
		onclear={noop}
	/>
	<p class="err" id="c5-err">{sample.wrongKey}</p>
</div>
<div class="row" data-state="code-empty">
	<CodeInput bind:value={code} invalid={false} placeholder={t.join.code.placeholder} oncomplete={noop} />
</div>
<div class="row" data-state="code-part">
	<CodeInput bind:value={part} invalid={false} placeholder={t.join.code.placeholder} oncomplete={noop} />
</div>
<div class="row" data-state="code-full">
	<CodeInput bind:value={full} invalid={false} placeholder={t.join.code.placeholder} oncomplete={noop} />
</div>
<div class="row" data-state="code-invalid">
	<CodeInput
		bind:value={wrong}
		invalid
		describedBy="c5-code-err"
		placeholder={t.join.code.placeholder}
		oncomplete={noop}
	/>
	<Alert variant="error" id="c5-code-err" class="plate">
		<AlertIcon aria-hidden="true" />
		<AlertTitle>{t.join.code.wrongTitle}</AlertTitle>
		<AlertDescription>{t.join.code.wrongBody}</AlertDescription>
	</Alert>
</div>

<style>
	.row {
		margin-block: var(--enc-space-lg);
		max-width: calc(var(--enc-size-tile) * 2.5);
	}
	.row :global(.plate) {
		margin-top: var(--enc-space-sm);
	}
	.err {
		margin: var(--enc-space-xs) 0 0;
		color: var(--enc-color-text-error);
		font-size: var(--enc-font-size-phone-small);
	}
</style>
