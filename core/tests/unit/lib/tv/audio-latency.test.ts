import { describe, expect, test } from 'bun:test';
import { androidWebView, audioLatencyHint, heardSec, outputDelaySec } from '$lib/tv/audio-latency';

const DESKTOP = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const PHONE =
	'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const WEBVIEW =
	'Mozilla/5.0 (Linux; Android 12; onn. 4K Streaming Box Build/SGZ1.221127.063; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36';

describe('audioLatencyHint', () => {
	test('desktop and phone browsers keep the default', () => {
		expect(audioLatencyHint('', DESKTOP)).toBeUndefined();
		expect(audioLatencyHint('?room=ABCD', PHONE)).toBeUndefined();
	});

	test('the Android shell and an Android WebView get playback', () => {
		expect(audioLatencyHint('?shell=android', DESKTOP)).toBe('playback');
		expect(audioLatencyHint('', WEBVIEW)).toBe('playback');
	});

	test('?audioLatency= overrides, as a category or seconds, on any browser', () => {
		expect(audioLatencyHint('?shell=android&audioLatency=interactive', WEBVIEW)).toBe('interactive');
		expect(audioLatencyHint('?audioLatency=balanced', DESKTOP)).toBe('balanced');
		expect(audioLatencyHint('?audioLatency=0.15', DESKTOP)).toBe(0.15);
	});

	test('a bad override is ignored, not obeyed', () => {
		for (const bad of ['', 'fast', '0', '-0.1', '2', 'NaN', 'Infinity']) {
			expect(audioLatencyHint(`?audioLatency=${bad}`, DESKTOP)).toBeUndefined();
			expect(audioLatencyHint(`?audioLatency=${bad}&shell=android`, DESKTOP)).toBe('playback');
		}
	});
});

describe('androidWebView', () => {
	test('only the Android shell and an Android WebView', () => {
		expect(androidWebView('?shell=android', DESKTOP)).toBe(true);
		expect(androidWebView('?room=ABCD', WEBVIEW)).toBe(true);
		expect(androidWebView('', DESKTOP)).toBe(false);
		expect(androidWebView('?shell=ios', PHONE)).toBe(false);
	});
});

describe('output latency', () => {
	test('sums base and output latency, a missing or bad value counting as 0', () => {
		expect(outputDelaySec({ baseLatency: 0.04, outputLatency: 0.06 })).toBeCloseTo(0.1, 9);
		expect(outputDelaySec({ baseLatency: 0.01 })).toBe(0.01);
		expect(outputDelaySec({ baseLatency: Number.NaN, outputLatency: -1 })).toBe(0);
		expect(outputDelaySec(null)).toBe(0);
	});

	test('the heard position trails the element by the delay and never goes below 0', () => {
		expect(heardSec(10, 0.1)).toBeCloseTo(9.9, 9);
		expect(heardSec(10, 0)).toBe(10);
		expect(heardSec(0.05, 0.1)).toBe(0);
	});
});
