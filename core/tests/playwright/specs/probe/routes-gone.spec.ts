// #3959: /api/stats, /api/metrics and the old bulk library route are gone, even for the host.
import { test, expect } from '../../world/fixtures';

test('the removed stats, metrics and bulk routes answer as missing', async ({ world }) => {
	for (const path of ['/api/stats', '/api/metrics', '/api/metrics?format=csv'])
		expect((await world.hostGet(path)).status, path).toBe(404);
	// `bulk` now lands on `[mediaId]`, which has no POST.
	const host = await world.openPhone('Host');
	await world.becomeHost(host);
	const bulk = await host.request.post('/api/admin/library/bulk', { data: { action: 'remake', ids: [] } });
	expect(bulk.status()).toBe(405);
});
