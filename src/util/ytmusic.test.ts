import { describe, expect, test } from 'bun:test';
import {
	createdPlaylistId,
	libraryState,
	parseCollection,
	parseHistory,
	parsePlaylistOptions,
	parseRating,
	parseSubscription,
	parseTrack,
	playlistEditSucceeded
} from './ytmusic';

const runs = (...texts: string[]) => ({ runs: texts.map((text) => ({ text })) });

const row = (id: string, name: string, entry?: string) => ({
	musicResponsiveListItemRenderer: {
		playlistItemData: { videoId: id, ...(entry ? { playlistSetVideoId: entry } : {}) },
		flexColumns: [
			{ musicResponsiveListItemFlexColumnRenderer: { text: runs(name) } },
			{
				musicResponsiveListItemFlexColumnRenderer: {
					text: {
						runs: [{ text: 'Singer', navigationEndpoint: { browseEndpoint: { browseId: 'UCsinger' } } }]
					}
				}
			}
		],
		fixedColumns: [{ musicResponsiveListItemFixedColumnRenderer: { text: runs('3:00') } }]
	}
});

const saveButton = (saved: boolean) => ({
	toggleButtonRenderer: {
		isToggled: saved,
		defaultServiceEndpoint: { likeEndpoint: { status: 'LIKE', target: { playlistId: 'OLAKsaved' } } },
		toggledServiceEndpoint: { likeEndpoint: { status: 'INDIFFERENT', target: { playlistId: 'OLAKsaved' } } }
	}
});

const header = (buttons: unknown[] = []) => ({
	musicResponsiveHeaderRenderer: { title: runs('A playlist'), subtitle: runs('Playlist', ' • ', '2026'), buttons }
});

const page = (headerRenderer: unknown, rows: unknown[]) => ({
	contents: {
		twoColumnBrowseResultsRenderer: {
			tabs: [{ tabRenderer: { content: { sectionListRenderer: { contents: [headerRenderer] } } } }],
			secondaryContents: {
				sectionListRenderer: { contents: [{ musicPlaylistShelfRenderer: { contents: rows } }] }
			}
		}
	}
});

describe('what the account does', () => {
	test('reads the like button', () => {
		const next = (status: string) => ({
			playerOverlays: { playerOverlayRenderer: { actions: [{ likeButtonRenderer: { likeStatus: status } }] } }
		});
		expect(parseRating(next('LIKE'))).toBe('LIKE');
		expect(parseRating(next('DISLIKE'))).toBe('DISLIKE');
		expect(parseRating(next('INDIFFERENT'))).toBe('INDIFFERENT');
		expect(parseRating({})).toBe('INDIFFERENT');
	});

	test('lists the playlists to add to, and which already hold the song', () => {
		const options = parsePlaylistOptions({
			contents: [
				{
					addToPlaylistRenderer: {
						playlists: [
							{
								playlistAddToOptionRenderer: {
									playlistId: 'PLa',
									title: { simpleText: 'Road trip' },
									containsSelectedVideos: 'ALL'
								}
							},
							{
								playlistAddToOptionRenderer: {
									playlistId: 'PLb',
									title: runs('Gym'),
									containsSelectedVideos: 'NONE'
								}
							}
						]
					}
				}
			]
		});
		expect(options).toEqual([
			{ id: 'PLa', title: 'Road trip', contains: true },
			{ id: 'PLb', title: 'Gym', contains: false }
		]);
		expect(parsePlaylistOptions({})).toEqual([]);
	});

	test('knows whether an album is saved from its save button', () => {
		expect(libraryState({ buttons: [saveButton(false)] })).toEqual({ saved: false, saveId: 'OLAKsaved' });
		expect(libraryState({ buttons: [saveButton(true)] })).toEqual({ saved: true, saveId: 'OLAKsaved' });
		expect(libraryState({ buttons: [] })).toBeUndefined();
	});

	test('reads whether an edit succeeded and the id of a new playlist', () => {
		expect(playlistEditSucceeded({ status: 'STATUS_SUCCEEDED' })).toBe(true);
		expect(playlistEditSucceeded({ status: 'STATUS_FAILED' })).toBe(false);
		expect(playlistEditSucceeded({})).toBe(false);
		expect(createdPlaylistId({ playlistId: 'PLnew' })).toBe('PLnew');
		expect(createdPlaylistId({})).toBeUndefined();
	});

	test('reads an artist subscription', () => {
		const artist = (subscribed: boolean) => ({
			header: {
				musicImmersiveHeaderRenderer: {
					subscriptionButton: { subscribeButtonRenderer: { subscribed, channelId: 'UCchan' } }
				}
			}
		});
		expect(parseSubscription(artist(true))).toEqual({ subscribed: true, channelId: 'UCchan' });
		expect(parseSubscription(artist(false))).toEqual({ subscribed: false, channelId: 'UCchan' });
		expect(parseSubscription({})).toBeUndefined();
	});

	test('groups the history by when', () => {
		const history = parseHistory({
			contents: {
				singleColumnBrowseResultsRenderer: {
					tabs: [
						{
							tabRenderer: {
								content: {
									sectionListRenderer: {
										contents: [
											{
												musicShelfRenderer: {
													title: runs('Today'),
													contents: [row('aaaaaaaaaaa', 'One'), row('bbbbbbbbbbb', 'Two')]
												}
											},
											{
												musicShelfRenderer: {
													title: runs('Yesterday'),
													contents: [row('ccccccccccc', 'Three')]
												}
											}
										],
										continuations: [{ nextContinuationData: { continuation: 'next' } }]
									}
								}
							}
						}
					]
				}
			}
		});
		expect(history.sections.map((s) => [s.title, s.tracks.length])).toEqual([
			['Today', 2],
			['Yesterday', 1]
		]);
		expect(history.continuation).toBe('next');
	});
});

describe('playlist pages', () => {
	test('a track keeps its place in the playlist', () => {
		expect(parseTrack(row('aaaaaaaaaaa', 'One', 'ENTRY1'))?.setVideoId).toBe('ENTRY1');
		expect(parseTrack(row('aaaaaaaaaaa', 'One'))?.setVideoId).toBeUndefined();
	});

	test('an own playlist is editable and has no save button', () => {
		const own = {
			musicEditablePlaylistDetailHeaderRenderer: {
				...header(),
				header: header(),
				editHeader: { musicPlaylistEditHeaderRenderer: { privacy: 'PRIVATE' } }
			}
		};
		const parsed = parseCollection(page(own, [row('aaaaaaaaaaa', 'One', 'E1')]), 'PLAYLIST', 'PLown');
		expect(parsed?.page.editable).toBe(true);
		expect(parsed?.page.privacy).toBe('PRIVATE');
		expect(parsed?.page.saved).toBeUndefined();
		expect(parsed?.page.tracks[0]?.setVideoId).toBe('E1');
	});

	test("someone else's playlist is not editable and says whether it is saved", () => {
		const parsed = parseCollection(
			page(header([saveButton(true)]), [row('aaaaaaaaaaa', 'One')]),
			'PLAYLIST',
			'PLother'
		);
		expect(parsed?.page.editable).toBeUndefined();
		expect(parsed?.page.saved).toBe(true);
		expect(parsed?.page.saveId).toBe('OLAKsaved');
	});
});
