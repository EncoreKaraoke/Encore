<script lang="ts">
	import JoinBadge from '$lib/tv/JoinBadge.svelte';
	import Icon from './TvIcon.svelte';

	/** NOBODY HAS JOINED. See docs/FRONTEND.md#the-attract-and-lobby-idles. */
	interface Props {
		qrDataUrl: string;
		joinUrl: string;
		/** The typed path's address, `joinAddressLabel(joinUrl)`. */
		joinLabel: string;
		roomCode?: string | null;
		/** The rotating line, owned by /tv so its clock outlives this screen. */
		phrase: string;
	}

	let { qrDataUrl, joinUrl, joinLabel, roomCode = null, phrase }: Props = $props();
</script>

<!-- ONE COLUMN, join first: this screen's one job is the first phone in, so the QR leads and the words follow. -->
<div class="attract">
	<div class="brand">Encore</div>
	<div class="col">
		<JoinBadge qrDataUrl={qrDataUrl} joinUrl={joinUrl} placement="hero" size="var(--tv-attract-qr)" />
		<!-- The typed path, on one line: the address, then the code a camera that will not scan leaves. -->
		<p class="join-text">
			<span class="jt-url">{joinLabel}</span>
			<!-- The code chip (#1468): a # mark, then the code; "Room code" is its name. -->
			{#if roomCode}<Icon name="hash" /><span class="jt-code" aria-label="Room code {roomCode}">{roomCode}</span>{/if}
		</p>
		<!-- `Karaoke` never rotates: it is what tells a stranger what they are looking at. -->
		<p class="phrase-kick">Karaoke</p>
		<div class="phrase-box">
			{#key phrase}
				<div class="phrase-line">{phrase}</div>
			{/key}
		</div>
	</div>
</div>

<style>
	.attract {
		position: absolute;
		inset: 0;
		z-index: var(--z-tv-screen);
		/* The Spotlight ground: the QR's quiet zone is the screen's one lit surface. */
		background: var(--bg);
	}
	/* Quiet ink in the corner. Its offset from the edge is what proves the stage chrome clears the overscan region:
	   the e2e stageBrand anchor reads this. */
	.brand {
		position: absolute;
		top: var(--tv-safe-y);
		left: var(--tv-safe-x);
		font-weight: 800;
		font-size: var(--tv-body);
		color: var(--ink-dim);
	}
	.col {
		position: absolute;
		inset: var(--tv-safe-y) var(--tv-safe-x);
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		text-align: center;
		/* The address is ONE unbreakable token: no overflow-wrap, because shrinking beats breaking. */
		--tv-attract-qr: clamp(220px, 30vmin, 400px);
	}
	p {
		margin: 0;
	}
	/* The address, then the # and the code, on one centred line. */
	.join-text {
		display: flex;
		align-items: center;
		gap: 0.3em;
		margin-top: 3vh;
		font-size: var(--tv-name);
		color: var(--ink-dim);
	}
	.jt-url {
		font-size: var(--tv-name);
		font-weight: 800;
		color: var(--ink);
		font-variant-numeric: tabular-nums;
		margin-right: 0.8em;
	}
	/* Its `padding-left` equals its `letter-spacing`: tracking adds space after the last glyph too, and a centred line
	   box includes it. */
	.jt-code {
		font-size: var(--tv-name);
		font-weight: 800;
		letter-spacing: 0.14em;
		padding-left: 0.14em;
		color: var(--ink);
	}
	.phrase-kick {
		margin-top: 5vh;
		font-size: var(--tv-name);
		font-weight: 700;
		color: var(--ink-dim);
	}
	/* FIXED height, so a one- and a two-line phrase never move the label above it. The 1.03 here is the same
	   line-height `.phrase-line` sets, and the two MUST agree or the box no longer holds whole lines. Full width, too:
	   shrunk to its text in the centred column, its edge moved when the phrase or the font arrived (CLAIM 11). */
	.phrase-box {
		align-self: stretch;
		height: calc(var(--tv-phrase) * 1.03 * var(--tv-phrase-lines));
		margin-top: 1vh;
		display: grid;
		align-content: center;
		justify-items: center;
		overflow: hidden;
	}
	.phrase-line {
		font-size: var(--tv-phrase);
		font-weight: 800;
		letter-spacing: -0.02em;
		line-height: 1.03;
		max-width: 22ch;
		text-wrap: balance;
	}
	/* A CUT, THEN A FADE-IN, replayed by the `{#key phrase}` remount: the old line unmounts at once and the
	   new one fades in over 600 ms. Not a crossfade. 600 ms is a deliberate exception to the motion tokens: a slower
	   swap for a screen nobody is acting on. A CSS animation, NEVER a Svelte transition directive, which never
	   consults the media query. Under `reduce` this does not apply AND the clock is off. */
	@media (prefers-reduced-motion: no-preference) {
		.phrase-box .phrase-line {
			animation: phrase-fade 0.6s ease-out;
		}
	}
	@keyframes phrase-fade {
		from {
			opacity: 0;
		}
		to {
			opacity: 1;
		}
	}
</style>
