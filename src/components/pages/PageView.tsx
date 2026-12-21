'use client';

import { memo } from 'react';
import { usePage } from '../../hooks/usePage';
import type { ArtistPageData, CollectionPageData, PageRef } from '../../types/pages';
import ArtistPage from './ArtistPage';
import CollectionPage from './CollectionPage';
import LibraryPage from './LibraryPage';
import SongPage from './SongPage';
import { PageError } from './PageParts';
import { ArtistSkeleton, CollectionSkeleton } from './Skeletons';

function Page({ page }: Readonly<{ page: PageRef }>) {
	const { data, loading, error, retry } = usePage(page);

	if (data) {
		if (data.type === 'ARTIST') return <ArtistPage data={data as ArtistPageData} />;
		return <CollectionPage data={data as CollectionPageData} />;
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
