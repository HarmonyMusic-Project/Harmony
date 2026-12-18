/**
 * Where the mix being played has got to, for what is drawn to follow it: the mix writes it as it goes, the player bar reads
 * it every frame. It is plain shared state, not an atom, as it changes dozens of times a second.
 */
export const mixLive = {
	/** How far through the overlap it is (0..1): by the outgoing song's own position, not the clock. */
	progress: 0,
	/** How much of the outgoing song has gone from what is heard (0 all there, 1 gone). */
	gone: 0
};
