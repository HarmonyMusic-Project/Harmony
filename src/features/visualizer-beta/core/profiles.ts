import { BETA_CONTRACT_VERSION, type QualityProfile, type QualityProfileId } from './types';

/** Starting values; they have to be measured on real devices. */
export const PROFILES: Readonly<Record<QualityProfileId, QualityProfile>> = {
	eco: { v: BETA_CONTRACT_VERSION, id: 'eco', backend: 'canvas2d', maxParticles: 2000, maxDpr: 1, targetFps: 30 },
	balanced: {
		v: BETA_CONTRACT_VERSION,
		id: 'balanced',
		backend: 'webgl2',
		maxParticles: 8000,
		maxDpr: 1.5,
		targetFps: 60
	},
	high: { v: BETA_CONTRACT_VERSION, id: 'high', backend: 'webgl2', maxParticles: 20000, maxDpr: 2, targetFps: 60 }
};

/** Eco unless the device clearly is a desktop (a fine pointer and a wide screen). */
export function defaultProfile(env: { coarsePointer: boolean; width: number }): QualityProfile {
	return env.coarsePointer || env.width < 900 ? PROFILES.eco : PROFILES.balanced;
}

/** The pixel ratio a canvas gets: the device's, but never above the profile's cap and never below 1. */
export function clampDpr(deviceRatio: number, profile: QualityProfile): number {
	if (!Number.isFinite(deviceRatio) || deviceRatio < 1) return 1;
	return Math.min(deviceRatio, profile.maxDpr);
}
