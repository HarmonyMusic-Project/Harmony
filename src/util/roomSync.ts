/**
 * What the host's player is doing, as a guest last heard it. Kept outside React: the player reads it whenever its
 * audio is able to seek, which is often well after the message arrived (a new song has to load first).
 */
export const roomPlayback = { mediaId: null as string | null, seconds: 0, at: 0, isPlaying: false };

export function setRoomPlayback(next: { mediaId: string | null; seconds: number; isPlaying: boolean }) {
	Object.assign(roomPlayback, next, { at: Date.now() });
}

/** Where the host is now: the position reported, plus the time gone by since if it was playing. */
export const roomPosition = () =>
	roomPlayback.seconds + (roomPlayback.isPlaying ? (Date.now() - roomPlayback.at) / 1000 : 0);
