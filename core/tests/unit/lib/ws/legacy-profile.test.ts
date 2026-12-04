// ENC-API-081 old-UI shim (DL-BLD-38): the old Server page reads the model profile by today's flat names and writes
// them back as a profile patch; `mergeProfile` is the per-field apply, adopt and roll back the settings write uses.
import { expect, test } from 'bun:test';
import { DEFAULT_MODEL_PROFILE, mergeProfile, processSettingsOf, type ProcessSettings } from '$lib/contract';
import { legacyProfilePatch } from '$lib/ws/legacy-adapter';

test('every flat model field writes the profile field it reads from, and round-trips', () => {
	const flat: ProcessSettings = {
		defaultEngine: 'roformer',
		defaultModel: 'bs-roformer-1297',
		enqueueUpgrade: true,
		upgradeEngine: 'demucs',
		upgradeModel: 'htdemucs_ft',
		defaultFetcher: 'ytdlp',
		asrModel: 'small',
		syncMode: 'lines',
		// The old pages have no aligner picker, so the shim writes none and it stays the profile's.
		aligner: DEFAULT_MODEL_PROFILE.align.aligner
	};
	const patch = legacyProfilePatch(flat);
	expect(patch).toEqual({
		stems: {
			engine: 'roformer',
			model: 'bs-roformer-1297',
			autoUpgrade: true,
			upgradeEngine: 'demucs',
			upgradeModel: 'htdemucs_ft'
		},
		align: { asrModel: 'small', mode: 'line' },
		fetch: { source: 'ytdlp' }
	});
	expect(processSettingsOf(mergeProfile(DEFAULT_MODEL_PROFILE, patch))).toEqual(flat);
	expect(legacyProfilePatch({ syncMode: 'forced' })).toEqual({ align: { mode: 'word' } });
	expect(legacyProfilePatch({})).toEqual({});
});

test('mergeProfile takes only the fields the patch names, from the source it is given', () => {
	const server = {
		...DEFAULT_MODEL_PROFILE,
		maxQualityRank: 20,
		align: { ...DEFAULT_MODEL_PROFILE.align, asrModel: 'medium' as const }
	};
	const onScreen = { ...DEFAULT_MODEL_PROFILE, cpuFallbackAfterSec: 300 };
	// Adopting one write's answer moves the fields it sent, and keeps a concurrent write's field on screen.
	const adopted = mergeProfile(onScreen, { align: { asrModel: 'small' } }, server);
	expect(adopted.align.asrModel).toBe('medium');
	expect(adopted.align.mode).toBe(onScreen.align.mode);
	expect(adopted.maxQualityRank).toBeNull();
	expect(adopted.cpuFallbackAfterSec).toBe(300);
	// A top-level field, null included.
	expect(mergeProfile(server, { maxQualityRank: null }).maxQualityRank).toBeNull();
});
