'use client';

import { Box } from '@chakra-ui/react';
import { keyframes } from '@emotion/react';
import { memo, useRef } from 'react';
import { usePage } from '../../hooks/usePage';
import type { ArtistPageData, CollectionPageData, PageRef } from '../../types/pages';
import ArtistPage from './ArtistPage';
import CollectionPage from './CollectionPage';
import LibraryPage from './LibraryPage';
import SongPage from './SongPage';
import { PageError } from './PageParts';
import { ArtistSkeleton, CollectionSkeleton } from './Skeletons';

const fadeIn = keyframes`from { opacity: 0; } to { opacity: 1; }`;

function Page({ page }: Readonly<{ page: PageRef }>) {
	const { data, loading, error, retry } = usePage(page);
	// Only what takes the place of a skeleton fades in: a page that was there from the start comes in with its view.
	const waited = useRef(false);
	if (!data && loading) waited.current = true;

	if (data) {
		return (
			<Box w='100%' h='100%' animation={waited.current ? `${fadeIn} 0.3s ease-out` : undefined}>
				{data.type === 'ARTIST' ? <ArtistPage data={data as ArtistPageData} /> : <CollectionPage data={data as CollectionPageData} />}
			</Box>
		);
	}
	if (loading) return page.kind === 'artist' ? <ArtistSkeleton /> : <CollectionSkeleton thumbs={page.kind === 'playlist'} />;
	return error ? <PageError retry={retry} /> : null;
}

/** The open artist / album / playlist page; renders nothing when no page is open. */
export default memo(function PageView({ page }: Readonly<{ page: PageRef }>) {
	if (page.kind === 'library') return <LibraryPage />;
	// A song fetches and shows itself, as it has its own kinds of missing and failing.
	if (page.kind === 'song') return <SongPage key={page.id} id={page.id} />;
	// Keyed by page so each one starts at the top and with its own state.
	return <Page key={`${page.kind}:${page.id}`} page={page} />;
});
