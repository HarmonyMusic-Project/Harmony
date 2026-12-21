/**
 * What Discord adds to the address of an activity it opens. The SDK can't be set up without them, so they also say, before
 * it is loaded, whether this is one. Read once, as the page starts: the address changes as pages are opened.
 */
const openedByDiscord = () => {
	if (typeof window === 'undefined') return false;
	const params = new URLSearchParams(window.location.search);
	const platform = params.get('platform');
	return !!params.get('frame_id') && !!params.get('instance_id') && (platform === 'desktop' || platform === 'mobile');
};
const inDiscord = openedByDiscord();

/**
 * Whether Harmony is running as a Discord activity, which can't save files or open windows of its own. Only true in the
 * browser, and only inside Discord.
 */
export const isDiscord = () => inDiscord;

/** Discord's SDK, which is big and only of use inside Discord: nobody else downloads it. Asked for as the page starts. */
export const discordLibrary = inDiscord ? import('@discord/embedded-app-sdk') : null;
// Whoever waits for it handles a failure; this only keeps it from being reported as unhandled before then.
discordLibrary?.catch(() => {});
