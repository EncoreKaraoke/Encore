// A leaf, so fixtures.ts (openTv) and tv-room.ts (openTvRoom) can both install it without importing each other.

/**
 * A TV whose sound has had its press. In the pinned image the page's AudioContext resumes on load only when a
 * Playwright CDP call happened to grant the frame activation first (docs/E2E.md#autoplay), so now and then it stays
 * `suspended` and the new TV rightly shows T-07 a second on (#2117), failing a spec of another screen. Those install
 * this so the context reads `running`; T-07's real-path test uses world/autoplay.ts's policy instead.
 */
export function soundOn() {
	const real = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'state')!.get!;
	Object.defineProperty(BaseAudioContext.prototype, 'state', {
		configurable: true,
		get(this: BaseAudioContext) {
			return real.call(this) === 'closed' ? 'closed' : 'running';
		}
	});
}
