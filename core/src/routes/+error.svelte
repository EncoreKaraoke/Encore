<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';

	// The server inlines this page's styles (hooks.server.ts, `data-error-page`). This lazy import covers an error
	// rendered on the client; it is not static because the client loads this page on every route.
	void import('../error-page.css');
</script>

<!-- No dock here, so the page carries its own way back: the TV to its stage, anyone else to the Sing tab. The top bar
	is PageHeader's (#1466), its arrow going where the link goes, and the link stays the page's one action. Drawn here,
	not with PageHeader: this component loads on every route, and PageHeader put ~17 KB gz of JS on /tv. The title says
	what happened, so the server's default message is not said again. -->
<div class="app-shell" data-error-page>
	<header class="err-head">
		<a class="err-back" href={page.url.pathname.startsWith('/tv') ? resolve('/tv') : resolve('/')} aria-label="Back"
			><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 19-7-7 7-7M19 12H5" /></svg></a
		>
		<h1>{page.status === 404 ? 'Not found' : 'Something went wrong'}</h1>
	</header>
	<main class="err-body">
		<a href={page.url.pathname.startsWith('/tv') ? resolve('/tv') : resolve('/')}>Back to the room</a>
	</main>
</div>
