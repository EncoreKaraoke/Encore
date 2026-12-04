// ENC-ADMA-001 (00-shell §3): the log link's key leaves the URL once (ADM-SH-14), the key travels only in a POST body,
// and a lost session keeps the unsaved form for after sign-in (ADM-SH-13, AR-29).
import { expect, test } from 'bun:test';
import { oneShot, takeLinkKey } from '$lib/admin/link-key';
import { signInWithKey } from '$lib/admin/sign-in';
import { DRAFT_PREFIX, draftKey, stashDraft, takeDraft } from '$lib/admin/draft';
import { sessionLost } from '$lib/admin/api';
import { t as admin } from '$lib/copy/en-admin';

const KEY = 'ADMIN-KEY-EXAMPLE-PLACEHOLDER';

function fakeHistory() {
	const calls: { state: unknown; url: string }[] = [];
	return {
		calls,
		state: { 'sveltekit:history': 3 },
		replaceState: (state: unknown, _: string, url: string) => calls.push({ state, url })
	};
}

test('ADM-SH-14: #k= is read and stripped with replaceState, keeping the path, the query and history.state', () => {
	const hist = fakeHistory();
	const key = takeLinkKey({ hash: `#k=${KEY}`, pathname: '/admin/sign-in', search: '?next=%2Fadmin' }, hist as never);
	expect(key).toBe(KEY);
	expect(hist.calls).toEqual([{ state: { 'sveltekit:history': 3 }, url: '/admin/sign-in?next=%2Fadmin' }]);
	expect(hist.calls[0]!.url).not.toContain(KEY);
});

test('ADM-SH-14: no k leaves the URL alone; an empty k is still stripped but gives nothing to send', () => {
	const hist = fakeHistory();
	expect(takeLinkKey({ hash: '', pathname: '/admin', search: '' }, hist as never)).toBeNull();
	expect(takeLinkKey({ hash: '#fails', pathname: '/admin/metrics', search: '' }, hist as never)).toBeNull();
	expect(hist.calls).toHaveLength(0);
	expect(takeLinkKey({ hash: '#k=', pathname: '/admin', search: '' }, hist as never)).toBeNull();
	expect(hist.calls).toEqual([{ state: hist.state, url: '/admin' }]);
});

test('ADM-SH-14: the layout hands the key out once, then holds no copy', () => {
	const take = oneShot(KEY);
	expect(take()).toBe(KEY);
	expect(take()).toBeNull();
	expect(oneShot(null)()).toBeNull();
});

test('00-shell §3.2: the key goes in a POST body to /api/admin/session, never in a URL', async () => {
	const seen: { url: string; init: RequestInit }[] = [];
	const answer = (status: number, body: unknown) =>
		(async (url: string, init: RequestInit) => {
			seen.push({ url, init });
			return new Response(JSON.stringify(body), { status });
		}) as unknown as typeof fetch;
	expect(await signInWithKey(`  ${KEY}\n`, answer(200, { ok: true, data: { until: 'x', via: 'key' } }))).toEqual({
		until: 'x'
	});
	expect(seen[0]!.url).toBe('/api/admin/session');
	expect(seen[0]!.init.method).toBe('POST');
	expect(seen[0]!.init.credentials).toBe('same-origin');
	expect(JSON.parse(String(seen[0]!.init.body))).toEqual({ key: KEY });
	expect(await signInWithKey('wrong', answer(401, { ok: false, code: 'forbidden', retryable: false }))).toBe('wrong');
	expect(await signInWithKey('x', answer(500, 'crash'))).toBe('unreachable');
	// A-04 §5: a deployment that limits tries answers 429, its own message.
	expect(await signInWithKey('x', answer(429, { ok: false, code: 'rate_limited', retryable: true }))).toBe('locked');
	const offline = (async () => {
		throw new TypeError('offline');
	}) as unknown as typeof fetch;
	expect(await signInWithKey(KEY, offline)).toBe('unreachable');
	// Blank, or a paste past 512 characters (A-04 §11), sends nothing.
	const before = seen.length;
	expect(await signInWithKey('   ', answer(200, {}))).toBe('wrong');
	expect(await signInWithKey('k'.repeat(513), answer(200, {}))).toBe('wrong');
	expect(seen).toHaveLength(before);
	for (const { url } of seen) expect(url).not.toContain(KEY);
});

function memoryStore() {
	const m = new Map<string, string>();
	return {
		m,
		getItem: (k: string) => m.get(k) ?? null,
		setItem: (k: string, v: string) => void m.set(k, v),
		removeItem: (k: string) => void m.delete(k)
	};
}

test('AR-29: a draft is kept per route in enc-admin-draft:{route} and comes back once', () => {
	const store = memoryStore();
	expect(draftKey('/admin/library/m-1?tab=lyrics#l3')).toBe(`${DRAFT_PREFIX}/admin/library/m-1`);
	stashDraft('/admin/library/m-1?tab=lyrics', { line: 3, text: 'edited words' }, store);
	expect([...store.m.keys()]).toEqual(['enc-admin-draft:/admin/library/m-1']);
	expect(takeDraft('/admin/library/m-2', store)).toBeNull();
	expect(takeDraft('/admin/library/m-1', store)).toEqual({ line: 3, text: 'edited words' });
	expect(takeDraft('/admin/library/m-1', store)).toBeNull();
	expect(store.m.size).toBe(0);
});

test('AR-29: a corrupt, foreign or missing storage loses the draft, never the sign-in', () => {
	const store = memoryStore();
	store.m.set(draftKey('/admin/x'), '{not json');
	expect(takeDraft('/admin/x', store)).toBeNull();
	store.m.set(draftKey('/admin/x'), JSON.stringify({ draft: 'no version' }));
	expect(takeDraft('/admin/x', store)).toBeNull();
	const full = {
		...memoryStore(),
		setItem: () => {
			throw new Error('QuotaExceededError');
		}
	};
	expect(() => stashDraft('/admin/x', 'a', full)).not.toThrow();
	expect(() => stashDraft('/admin/x', 'a', null)).not.toThrow();
	expect(takeDraft('/admin/x', null)).toBeNull();
});

test('ADM-SH-13: a lost session stashes the unsaved form, then goes to sign-in with the banner and `next`', () => {
	const store = memoryStore();
	const went: string[] = [];
	sessionLost('/admin/library/m-1', { text: 'edited words' }, (h) => went.push(h), store);
	expect(went).toEqual(['/admin/sign-in?expired=1&next=%2Fadmin%2Flibrary%2Fm-1']);
	expect(takeDraft('/admin/library/m-1', store)).toEqual({ text: 'edited words' });
	// Nothing unsaved: nothing stored, the same trip.
	sessionLost('/admin/storage', null, (h) => went.push(h), store);
	expect(store.m.size).toBe(0);
	expect(went[1]).toBe('/admin/sign-in?expired=1&next=%2Fadmin%2Fstorage');
	expect(admin.admin.common.draftRestored).toBe('Your unsaved changes are back');
});
