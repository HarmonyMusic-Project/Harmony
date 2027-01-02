'use client';

import { PAGE_GAP } from '../general/PageTransition';
import { Box, Button, Center, Flex, Heading, IconButton, Text } from '@chakra-ui/react';
import Image from '../general/FadeImage';
import { useAtomValue, useSetAtom } from 'jotai';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { MdCheck, MdContentCopy, MdMoreHoriz, MdPause, MdPlayArrow, MdPlaylistAdd, MdPlaylistAddCheck, MdQueueMusic } from 'react-icons/md';
import { currentMediaIdAtom } from '../../atoms/CurrentMediaAtom';
import { currentPlaylistAtom } from '../../atoms/CurrentPlaylistAtom';
import { defaultMediaControls, isPlayingAtom, mediaControlsAtom } from '../../atoms/MediaControlAtom';
import { pageImageAtom } from '../../atoms/PageImageAtom';
import { saveToPlaylistAtom } from '../../atoms/SaveToPlaylistAtom';
import { useFlash } from '../../hooks/useFlash';
import { useQueueActions } from '../../hooks/useQueueActions';
import { useScrollFade } from '../../hooks/useScrollFade';
import { useSongMenu } from '../../hooks/useSongMenu';
import { useSongPage } from '../../hooks/useSongPage';
import { ContentType } from '../../types/content/ContentType';
import type { Media } from '../../types/content/Media';
import type { CollectionPageData, ArtistPageData, SongPageData } from '../../types/pages';
import { type Related, api, getImageUrl } from '../../util/api';
import { canActAsAccount } from '../../util/account';
import formatDuration from '../../util/formatDuration';
import { copyText } from '../../util/sessionLink';
import { songUrl } from '../../util/songUrl';
import { canControlAtom, canQueueAtom, isHostAtom, sendControl } from '../general/AppFlow';
import ShelfSection from '../layout/home/ShelfSection';
import { ArtistLinks, EntityLink } from './EntityLinks';
import { BackButton, Expandable, Section } from './PageParts';
import { CollectionSkeleton } from './Skeletons';
import TrackTable from './TrackTable';

const KIND_LABEL = { SONG: 'Song', VIDEO: 'Video', PODCAST: 'Episode' } as const;

function toMedia(song: SongPageData): Media {
	const base = {
		id: song.videoId,
		name: song.name,
		duration: song.duration,
		thumbnail: song.thumbnail
	};
	const artist = { id: song.artists[0]?.id || null, name: song.artists.map((a) => a.name).join(', ') };
	// Only audio tracks have an album; a video or episode plays as the app's own "video" kind of media.
	return song.kind === 'SONG'
		? { ...base, type: ContentType.Song, videoId: song.videoId, artist, album: song.album }
		: { ...base, type: ContentType.Video, artist, album: null };
}

/** The first lines of the song's lyrics, as plain text (timestamps removed). Null while loading or when there are none. */
function useLyricsPreview(song: SongPageData | null) {
	const [lines, setLines] = useState<string[] | null>(null);
	const id = song?.videoId;
	const wanted = song?.kind === 'SONG' && song.hasLyrics;
	const name = song?.name;
	const artist = song?.artists.map((a) => a.name).join(', ');
	const album = song?.album?.name;
	const duration = song?.duration;

	useEffect(() => {
		setLines(null);
		if (!id || !wanted) return;
		let cancelled = false;
		void api.content
			.lyrics(id, name, artist, album, duration)
			.then((result) => {
				if (cancelled || !result?.lyrics?.length) return;
				const plain = result.lyrics
					.map((line) => line.replace(/^\[\d{2}:\d{2}\.\d{2,3}\]\s*/, '').trim())
					.filter(Boolean);
				if (plain.length > 0) setLines(plain.slice(0, 8));
			})
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	}, [id, wanted, name, artist, album, duration]);

	return lines;
}

function Unavailable({ missing, retry }: Readonly<{ missing: boolean; retry: () => void }>) {
	return (
		<Center flexDirection='column' gap='12px' h='100%' minH='300px' p='20px' textAlign='center'>
			<BackButton />
			<Heading size='md'>{missing ? "This song isn't available." : "Couldn't load this song."}</Heading>
			<Text opacity={0.7} fontSize='sm' maxW='360px'>
				{missing
					? 'It may have been removed, made private, or the link may be wrong.'
					: 'Check your connection and try again.'}
			</Text>
			{!missing && <Button onClick={retry}>Try again</Button>}
		</Center>
	);
}

function SongContent({ song }: Readonly<{ song: SongPageData }>) {
	const setPageImage = useSetAtom(pageImageAtom);
	useEffect(() => {
		// Like the other pages, it is not cleared on the way out: the next page's picture replaces it.
		setPageImage(song.thumbnail || null);
	}, [song.thumbnail, setPageImage]);

	const fade = useScrollFade<HTMLDivElement>({ axis: 'y', fade: 36 });
	const [copied, flashCopied] = useFlash();
	const [copyFailed, flashCopyFailed] = useFlash();
	const { playNow, addMedia } = useQueueActions();
	const openMenu = useSongMenu();
	const setSaving = useSetAtom(saveToPlaylistAtom);
	const setControls = useSetAtom(mediaControlsAtom);
	const isHost = useAtomValue(isHostAtom);
	// In a session a guest given control plays it on the host's player; a guest who can add songs only queues it.
	const canControl = useAtomValue(canControlAtom);
	const canQueue = useAtomValue(canQueueAtom);
	const playing = useAtomValue(isPlayingAtom);
	const currentId = useAtomValue(currentMediaIdAtom);
	const queue = useAtomValue(currentPlaylistAtom);
	const media = useMemo(() => toMedia(song), [song]);
	const isCurrent = currentId === song.videoId;
	const queued = !!queue[song.videoId];
	const wide = song.kind !== 'SONG';
	const lyrics = useLyricsPreview(song);

	// What else YouTube Music has around the song: its album, the artist's top songs, and its "Related" tab.
	const albumId = song.album?.id;
	const artistId = song.artists[0]?.id;
	const [album, setAlbum] = useState<CollectionPageData | null>(null);
	const [artist, setArtist] = useState<ArtistPageData | null>(null);
	const [related, setRelated] = useState<Related | null>(null);
	useEffect(() => {
		let cancelled = false;
		setAlbum(null);
		setArtist(null);
		setRelated(null);
		if (albumId) void api.content.page.album(albumId).then((d) => !cancelled && setAlbum(d as CollectionPageData | null)).catch(() => {});
		if (artistId) void api.content.page.artist(artistId).then((d) => !cancelled && setArtist(d as ArtistPageData | null)).catch(() => {});
		void api.content.related(song.videoId).then((d) => !cancelled && setRelated(d));
		return () => {
			cancelled = true;
		};
	}, [albumId, artistId, song.videoId]);

	const albumFallback = useMemo(
		() => (album ? { thumbnail: album.thumbnail, album: { id: album.id, name: album.name }, artists: album.artists } : undefined),
		[album]
	);
	const artistFallback = useMemo(() => (artist ? { artists: [{ id: artist.id, name: artist.name }] } : undefined), [artist]);
	const topSongs = useMemo(() => (artist?.topSongs ?? []).filter((t) => t.videoId !== song.videoId).slice(0, 5), [artist, song.videoId]);

	const play = () => {
		if (isCurrent && isHost) setControls((c) => ({ ...(c ?? defaultMediaControls), isPlaying: !c?.isPlaying }));
		else if (isCurrent && canControl) sendControl({ type: playing ? 'pause' : 'play' });
		else playNow(media);
	};

	const share = async () => {
		const ok = await copyText(songUrl(song.videoId));
		(ok ? flashCopied : flashCopyFailed)();
	};

	const meta: React.ReactNode[] = [KIND_LABEL[song.kind]];
	if (song.artists.length > 0) meta.push(<ArtistLinks key='artists' artists={song.artists} />);
	if (song.album) meta.push(<EntityLink key='album' id={song.album.id}>{song.album.name}</EntityLink>);
	if (song.year) meta.push(song.year);
	const stats = [song.duration ? formatDuration(song.duration) : '', song.views, song.likes].filter(Boolean).join(' • ');
	const aboutArtist = related?.about;
	const shelves = related?.shelves ?? [];

	return (
		<Box ref={fade.ref} onScroll={fade.onScroll} style={fade.style} w='100%' h='100%' minW={0} overflowY='auto' overflowX='hidden' pb='40px' position='relative'>
			<Flex position='relative' direction='column' gap='24px' pl={{ base: '14px', md: '20px' }} pr={PAGE_GAP}>
				<Flex>
					<BackButton />
				</Flex>

				<Flex gap={{ base: '16px', md: '28px' }} direction={{ base: 'column', md: 'row' }} align={{ base: 'center', md: 'flex-end' }}>
					<Box
						position='relative'
						flexShrink={0}
						w={wide ? { base: 'min(320px, 100%)', md: '360px' } : { base: '200px', md: '232px' }}
						sx={{ aspectRatio: wide ? '16 / 9' : '1 / 1' }}
						borderRadius='8px'
						overflow='hidden'
						bg='#FFFFFF10'
						boxShadow='0 16px 40px #00000080'
					>
						{song.thumbnail && (
							<Image
								src={getImageUrl(song.thumbnail)}
								alt=''
								fill
								priority
								style={{ objectFit: 'cover' }}
								referrerPolicy='no-referrer'
								unoptimized
							/>
						)}
					</Box>

					<Flex direction='column' gap='8px' minW={0} w='100%' align={{ base: 'center', md: 'flex-start' }} textAlign={{ base: 'center', md: 'left' }}>
						<Heading size={{ base: 'xl', md: '3xl' }} lineHeight={{ base: 1.2, md: 1.15 }} wordBreak='break-word' noOfLines={3}>
							{song.name}
							{song.explicit && (
								<Text as='span' ml='10px' px='5px' fontSize='12px' borderRadius='3px' bg='#FFFFFF30' verticalAlign='middle' title='Explicit'>
									E
								</Text>
							)}
						</Heading>
						<Text fontSize={{ base: 'sm', md: 'md' }} opacity={0.9}>
							{meta.map((part, i) => (
								<Fragment key={i}>
									{i > 0 && ' • '}
									{part}
								</Fragment>
							))}
						</Text>
						{stats && (
							<Text fontSize='sm' opacity={0.65}>
								{stats}
							</Text>
						)}
						<Flex gap='10px' wrap='wrap' mt='8px' justify={{ base: 'center', md: 'flex-start' }}>
							{canQueue && (
								<Button
									bg='white'
									color='black'
									_hover={{ bg: '#E5E5E5' }}
									borderRadius='full'
									leftIcon={isCurrent && canControl && playing ? <MdPause fontSize='22px' /> : <MdPlayArrow fontSize='22px' />}
									onClick={play}
								>
									{isCurrent && canControl ? (playing ? 'Pause' : 'Resume') : canControl ? 'Play' : 'Add to queue'}
								</Button>
							)}
							{canControl && (
								<Button
									variant='outline'
									borderRadius='full'
									leftIcon={queued ? <MdPlaylistAddCheck fontSize='20px' /> : <MdPlaylistAdd fontSize='20px' />}
									isDisabled={queued}
									onClick={() => addMedia([media])}
								>
									{queued ? 'In the queue' : 'Add to queue'}
								</Button>
							)}
							{canActAsAccount() && (
								<Button variant='outline' borderRadius='full' leftIcon={<MdQueueMusic fontSize='20px' />} onClick={() => setSaving([media])}>
									Save to playlist
								</Button>
							)}
							<Button
								variant='outline'
								borderRadius='full'
								colorScheme={copyFailed ? 'red' : undefined}
								leftIcon={copied ? <MdCheck fontSize='18px' /> : <MdContentCopy fontSize='18px' />}
								onClick={() => void share()}
							>
								{copied ? 'Link copied' : copyFailed ? "Couldn't copy" : 'Share'}
							</Button>
							<IconButton
								variant='outline'
								isRound
								aria-label='More'
								title='More'
								icon={<MdMoreHoriz fontSize='22px' />}
								onClick={(event) => openMenu(event as never, media)}
							/>
						</Flex>
					</Flex>
				</Flex>

				{lyrics && (
					<Section title='Lyrics'>
						<Box maxW='760px' bg='#FFFFFF0D' borderRadius='12px' p={{ base: '14px', md: '18px' }}>
							<Text whiteSpace='pre-line' fontSize={{ base: 'md', md: 'lg' }} fontWeight={600} lineHeight='1.6' opacity={0.9}>
								{lyrics.join('\n')}
							</Text>
							<Text mt='10px' fontSize='sm' opacity={0.6}>
								Play the song to sing along with every line in the lyrics tab.
							</Text>
						</Box>
					</Section>
				)}

				{album && album.tracks.length > 1 && (
					<Section title={`From the ${album.kind.toLowerCase()}`}>
						<TrackTable tracks={album.tracks} fallback={albumFallback} showPlays />
					</Section>
				)}

				{topSongs.length > 0 && artist && (
					<Section title={`More from ${artist.name}`}>
						<TrackTable tracks={topSongs} fallback={artistFallback} showThumb showAlbum showPlays />
					</Section>
				)}

				{shelves.map((shelf, i) => (
					<ShelfSection key={`${shelf.title}-${i}`} shelf={shelf} />
				))}

				{aboutArtist && (
					<Section title={aboutArtist.title}>
						<Expandable text={aboutArtist.text} lines={5} />
					</Section>
				)}
			</Flex>
		</Box>
	);
}

/** One song, video or episode: its cover, details, actions, lyrics, and what else YouTube Music has around it. */
export default function SongPage({ id }: Readonly<{ id: string }>) {
	const { song, loading, missing, retry } = useSongPage(id);
	if (song) return <SongContent song={song} />;
	if (loading) return <CollectionSkeleton thumbs={false} />;
	return <Unavailable missing={missing} retry={retry} />;
}
