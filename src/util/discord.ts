/**
 * Whether Harmony is running as a Discord activity, which can't save files or open windows of its own. Only true in the
 * browser: the SDK is set up by AppFlow, and only inside Discord.
 */
export const isDiscord = () => typeof window !== 'undefined' && !!window.discordSDK;
