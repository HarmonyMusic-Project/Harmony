// The listener's own choices for the player, kept on this device between visits. Storage may be missing or refused
// (server, private windows, a locked-down frame), and then the player just starts from its defaults.
const KEY = 'harmony-player';

export type PlayerPreferences = { volume?: number; isMuted?: boolean };

export function loadPlayerPreferences(): PlayerPreferences {
	try {
		const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as PlayerPreferences;
		return {
			...(typeof saved.volume === 'number' && saved.volume >= 0 && saved.volume <= 1 && { volume: saved.volume }),
			...(typeof saved.isMuted === 'boolean' && { isMuted: saved.isMuted })
		};
	} catch {
		return {};
	}
}

export function savePlayerPreferences({ volume, isMuted }: Required<PlayerPreferences>) {
	try {
		localStorage.setItem(KEY, JSON.stringify({ volume, isMuted }));
	} catch {
		// Not kept this time.
	}
}
