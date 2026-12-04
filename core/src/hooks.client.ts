// S-02 (AR-28): a failure in the browser reaches the error page as a request id only ($lib/error-report).
import type { HandleClientError } from '@sveltejs/kit';
import { reportError } from '$lib/error-report';

export const handleError: HandleClientError = ({ error, event, status }) =>
	reportError(error, { route: event.route.id ?? event.url.pathname, status }, (line) =>
		console.error(`[encore] ${line}`)
	);
