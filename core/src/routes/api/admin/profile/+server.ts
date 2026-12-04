// PUT /api/admin/profile { engine, model, upgrade, fetcher, ASR and sync fields } (D-03, was part of PUT /api/settings).
// Admin only. See $lib/server/admin-settings.
import type { RequestHandler } from '@sveltejs/kit';
import { putGlobalGroup } from '$lib/server/admin-settings';

export const PUT: RequestHandler = (event) => putGlobalGroup('profile', event);
