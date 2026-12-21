// What a subtitle can hold in an artist's place: a length ("5:23"), or how often it was played ("28M plays").
const NOT_AN_ARTIST = /^(\d+(:\d{2})+|[\d.,]+\s*[KMB]?\s+(plays|views))$/i;

/**
 * The artist a song's subtitle names. They read "Artist • 2.5B plays • Album", but where the artist goes without saying
 * (the songs beside an artist found by a search) they begin with something else, which is not to be taken for one.
 */
export const subtitleArtist = (subtitle: string) => {
	const first = subtitle.split(' • ')[0]?.trim() ?? '';
	return NOT_AN_ARTIST.test(first) ? '' : first;
};
