import { describe, expect, test } from 'bun:test';
import { resolveBetaFlag } from '../core/featureFlags';
import { PROFILES, clampDpr, defaultProfile } from '../core/profiles';
import { type SessionCanvas, startSession } from '../core/session';
import { deriveStatus } from '../core/status';

describe('feature flag', () => {
	test('is off by default', () => {
		expect(resolveBetaFlag(null, undefined)).toBe(false);
		expect(resolveBetaFlag('garbage', '1')).toBe(false);
	});
	test('build default turns it on, a stored false turns it off', () => {
		expect(resolveBetaFlag(null, '1')).toBe(true);
		expect(resolveBetaFlag('false', '1')).toBe(false);
		expect(resolveBetaFlag('true', undefined)).toBe(true);
	});
});

describe('profiles', () => {
	test('mobile gets eco, desktop balanced', () => {
		expect(defaultProfile({ coarsePointer: true, width: 1400 }).id).toBe('eco');
		expect(defaultProfile({ coarsePointer: false, width: 1400 }).id).toBe('balanced');
	});
	test('dpr is capped and never below 1', () => {
		expect(clampDpr(3, PROFILES.eco)).toBe(1);
		expect(clampDpr(3, PROFILES.high)).toBe(2);
		expect(clampDpr(Number.NaN, PROFILES.high)).toBe(1);
		expect(clampDpr(0.5, PROFILES.high)).toBe(1);
	});
});

describe('status', () => {
	test('no audio is idle, never reactive', () => {
		expect(deriveStatus({ audio: null, failed: false })).toBe('idle');
	});
	test('unavailable, error and live-only are honest', () => {
		expect(deriveStatus({ audio: { kind: 'unavailable', reason: 'drm' }, failed: false })).toBe('unavailable');
		expect(deriveStatus({ audio: null, failed: true })).toBe('error');
		expect(deriveStatus({ audio: { kind: 'live-only' }, failed: false })).toBe('reactive');
	});
});

describe('session lifecycle', () => {
	test('mount/unmount 20 times (disposing twice, as StrictMode may) leaves no observer open', () => {
		let open = 0;
		let created = 0;
		const env = {
			devicePixelRatio: () => 3,
			createObserver: () => {
				created++;
				open++;
				let closed = false;
				return {
					observe: () => {},
					disconnect: () => {
						if (!closed) open--;
						closed = true;
					}
				};
			}
		};
		const canvas: SessionCanvas = { width: 0, height: 0, clientWidth: 200, clientHeight: 100 };
		for (let i = 0; i < 20; i++) {
			const stop = startSession(canvas, PROFILES.eco, env);
			stop();
			stop();
		}
		expect(created).toBe(20);
		expect(open).toBe(0);
		expect(canvas.width).toBe(200);
		expect(canvas.height).toBe(100);
	});
});
