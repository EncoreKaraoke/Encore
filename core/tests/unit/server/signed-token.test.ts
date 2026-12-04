// The shared signer (03 D-08, D-04): HMAC-SHA256, a purpose, an expiry, single use.
import { expect, test } from 'bun:test';
import { createSigner } from '$lib/server/signed-token';

const clock = () => {
	let t = 1_000_000;
	return { now: () => t, add: (ms: number) => (t += ms) };
};

test('a token is taken once, for its own purpose, before it expires', () => {
	const c = clock();
	const s = createSigner(undefined, c.now);
	const tok = s.sign('playlist.restore', { id: 'p1' }, 10_000);
	expect(s.take(tok, 'line.undo')).toBeNull();
	expect(s.take<{ id: string }>(tok, 'playlist.restore')).toEqual({ id: 'p1' });
	expect(s.take(tok, 'playlist.restore')).toBeNull();

	const late = s.sign('playlist.restore', { id: 'p2' }, 10_000);
	c.add(10_000);
	expect(s.take(late, 'playlist.restore')).toBeNull();
});

test('a refused check does not spend the token, so a foreign caller cannot burn it', () => {
	const s = createSigner();
	const tok = s.sign('playlist.restore', { owner: 'a' }, 10_000);
	expect(s.take<{ owner: string }>(tok, 'playlist.restore', (d) => d.owner === 'b')).toBeNull();
	expect(s.take<{ owner: string }>(tok, 'playlist.restore', (d) => d.owner === 'a')).toEqual({ owner: 'a' });
});

test('a forged, edited, other-key or malformed token is refused', () => {
	const s = createSigner();
	const tok = s.sign('playlist.restore', { id: 'p1' }, 10_000);
	const [body, sig] = tok.split('.');
	const edited = Buffer.from(JSON.stringify({ use: 'playlist.restore', jti: 'x', exp: 9e15, data: { id: 'p9' } }));
	expect(s.take(`${edited.toString('base64url')}.${sig}`, 'playlist.restore')).toBeNull();
	expect(s.take(`${body}.${'A'.repeat(sig!.length)}`, 'playlist.restore')).toBeNull();
	expect(createSigner().take(tok, 'playlist.restore')).toBeNull();
	for (const bad of [undefined, 42, '', 'a.b.c', `${body}`, `${body}.`, 'x'.repeat(5000)])
		expect(s.take(bad, 'playlist.restore')).toBeNull();
	expect(s.take(tok, 'playlist.restore')).toEqual({ id: 'p1' });
});

test('the token carries no key: the signature is the only secret-derived part', () => {
	const key = Buffer.alloc(32, 7);
	const tok = createSigner(key).sign('playlist.restore', { id: 'p1' }, 10_000);
	expect(tok).not.toContain(key.toString('base64url'));
	expect(tok).not.toContain(key.toString('hex'));
});
