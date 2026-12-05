// #2947: `next` through the join is a redirect, so it is checked as one: a phone page here, or `/`.
import { expect, it } from 'bun:test';
import { joinNext, withJoinNext } from '$lib/join-next';

it('keeps a phone page here, its query too', () => {
	expect(joinNext('/settings/ready')).toBe('/settings/ready');
	expect(joinNext('/room/people')).toBe('/room/people');
	expect(joinNext('/song/abc?from=link')).toBe('/song/abc?from=link');
});

it('falls back to / for anything that leaves the origin', () => {
	for (const bad of [
		'//evil.example',
		'/\\evil',
		'/\\evil.example',
		'https://evil.example',
		'HtTp://evil.example',
		'javascript:alert(1)',
		'/\t/evil.example',
		'evil.example',
		''
	])
		expect(joinNext(bad), bad).toBe('/');
	expect(joinNext(null)).toBe('/');
	expect(joinNext(undefined)).toBe('/');
});

it('never returns to a door, an API, the TV or admin, dot segments resolved first', () => {
	for (const bad of ['/join', '/join/PINE42', '/removed', '/ended', '/admin', '/api/room', '/tv', '/room/../admin'])
		expect(joinNext(bad), bad).toBe('/');
	expect(joinNext('/joint')).toBe('/joint');
});

it('a path that resolves or decodes to another host, or to a refused area, is / (the #2956 review)', () => {
	for (const bad of [
		'/.//evil.example',
		'/x/..//evil.example',
		'/%2F%2Fevil.example',
		'/%2F/evil.example',
		'/%5C%5Cevil.example',
		'/%61dmin',
		'/%6Aoin/PINE42',
		'/api%2Froom',
		'/%E0'
	])
		expect(joinNext(bad), bad).toBe('/');
	expect(joinNext('/room/people/%C3%A9')).toBe('/room/people/%C3%A9');
});

it('withJoinNext adds ?next= only for a page worth returning to', () => {
	expect(withJoinNext('/join', '/settings/ready')).toBe('/join?next=%2Fsettings%2Fready');
	expect(withJoinNext('/join', '/')).toBe('/join');
	expect(withJoinNext('/join/PINE42', '//evil.example')).toBe('/join/PINE42');
});
