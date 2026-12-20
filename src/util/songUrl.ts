// Inside Discord the page's own address is Discord's, which means nothing to anyone outside it.
const PUBLIC_URL = 'https://harmony.tnfangel.com';

/** A link that opens a song's page in Harmony, in any browser or the desktop app. */
export const songUrl = (videoId: string) => {
	const inDiscord = typeof window !== 'undefined' && !!window.discordSDK;
	const origin = inDiscord || typeof window === 'undefined' ? PUBLIC_URL : window.location.origin;
	return `${origin}/?song=${encodeURIComponent(videoId)}`;
};
