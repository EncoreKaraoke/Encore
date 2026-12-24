<!-- ENC-NGSH-001 Profile (AT-SH-02): pushed from any tab's avatar, with Back; the tab under it stays lit (place.ts).
  shortcut: its rows are You's (G-29) until ENC-NGSET-011 builds Profile's own (#6126), and the You tab becomes its
  own page in ENC-NGYOU-001 (#5920). -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import EncPushPage from '$lib/client/shell/push/EncPushPage.svelte';
	import You from '$lib/client/you/You.svelte';
</script>

<EncPushPage title={t.nav.profile} parent={resolve('/')}>
	<You profile />
</EncPushPage>
