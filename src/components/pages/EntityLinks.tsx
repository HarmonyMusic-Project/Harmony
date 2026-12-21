'use client';

import { Text } from '@chakra-ui/react';
import { Fragment, type ReactNode } from 'react';
import { useRef } from 'react';
import { useNav } from '../../hooks/useNav';
import { api } from '../../util/api';
import type { Link } from '../../types/pages';
import { isLocalId } from '../../util/localFiles';
import { warmPage } from '../../util/warmPage';

/** Where a link goes, from the id YouTube gave it: channels are artists, MPRE… are albums. */
const isAlbumId = (id: string) => id.startsWith('MPRE');

/** A name that opens its artist or album page. Stops the click so a surrounding row doesn't also play. */
export function EntityLink({ id, children }: Readonly<{ id: string; children: ReactNode }>) {
	const { openArtist, openAlbum } = useNav();
	if (!id) return <>{children}</>;

	const open = () => (isAlbumId(id) ? openAlbum(id) : openArtist(id));

	return (
		<Text
			as='span'
			role='link'
			tabIndex={0}
			cursor='pointer'
			outline='none'
			_hover={{ textDecoration: 'underline' }}
			_focusVisible={{ textDecoration: 'underline' }}
			onClick={(e) => {
				e.stopPropagation();
				open();
			}}
			{...warmPage(isAlbumId(id) ? 'album' : 'artist', id)}
			onKeyDown={(e) => {
				if (e.key === 'Enter') {
					e.stopPropagation();
					e.preventDefault();
					open();
				}
			}}
		>
			{children}
		</Text>
	);
}

/** The id a name carries when YouTube gave it no page: it is looked up by name when clicked. */
const BY_NAME = 'name:';

/** An artist YouTube listed without a page of their own in the line: found by searching for the name when it is clicked. */
function ArtistByName({ name, children }: Readonly<{ name: string; children: ReactNode }>) {
	const { openArtist } = useNav();
	const busy = useRef(false);

	const open = async () => {
		if (busy.current) return;
		busy.current = true;
		try {
			const page = await api.content.searchPage(name, 'artists');
			const wanted = name.trim().toLowerCase();
			const artists = [...(page?.results ?? []), ...(page?.sections.flatMap((section) => section.items) ?? [])].filter(
				(item) => item.type === 'ARTIST'
			);
			const found = artists.find((item) => item.name.trim().toLowerCase() === wanted) ?? artists[0];
			if (found) openArtist(found.id);
		} finally {
			busy.current = false;
		}
	};

	return (
		<Text
			as='span'
			role='link'
			tabIndex={0}
			cursor='pointer'
			outline='none'
			_hover={{ textDecoration: 'underline' }}
			_focusVisible={{ textDecoration: 'underline' }}
			onClick={(e) => {
				e.stopPropagation();
				void open();
			}}
			onKeyDown={(e) => {
				if (e.key === 'Enter') {
					e.stopPropagation();
					e.preventDefault();
					void open();
				}
			}}
		>
			{children}
		</Text>
	);
}

/**
 * The artists of a line that have no link of their own. YouTube links the ones with a page, and leaves the rest as plain
 * words ("KAROL G, Judeline & rusowsky" with Judeline bare): in a part of the text that names an artist, the names left over
 * between the commas and ampersands are artists too.
 */
function unlinkedArtists(text: string, links: Link[]): Link[] {
	const artists = links.filter((link) => link.id.startsWith('UC'));
	if (artists.length === 0) return [];
	const extra: Link[] = [];
	for (const part of text.split(' • ')) {
		if (!artists.some((artist) => part.includes(artist.name))) continue;
		let rest = part;
		for (const link of links.slice().sort((a, b) => b.name.length - a.name.length)) rest = rest.split(link.name).join('|');
		for (const name of rest.split(/\||,| & | and /)) {
			const clean = name.trim();
			if (clean.length > 1 && /\p{L}/u.test(clean)) extra.push({ id: BY_NAME + clean, name: clean });
		}
	}
	return extra;
}

/** A song's title that opens its page. Stops the click so a surrounding row doesn't also play. */
export function SongLink({ id, children }: Readonly<{ id: string; children: ReactNode }>) {
	const { openSong } = useNav();
	// A local file has no page.
	if (!id || isLocalId(id)) return <>{children}</>;

	return (
		<Text
			as='span'
			role='link'
			tabIndex={0}
			cursor='pointer'
			outline='none'
			_hover={{ textDecoration: 'underline' }}
			_focusVisible={{ textDecoration: 'underline' }}
			onClick={(e) => {
				e.stopPropagation();
				openSong(id);
			}}
			onKeyDown={(e) => {
				if (e.key === 'Enter') {
					e.stopPropagation();
					e.preventDefault();
					openSong(id);
				}
			}}
		>
			{children}
		</Text>
	);
}

/** "Daft Punk, Julian Casablancas": each artist opens its page. */
export function ArtistLinks({ artists }: Readonly<{ artists: Link[] }>) {
	return (
		<>
			{artists.map((artist, i) => (
				<Fragment key={`${artist.id}-${artist.name}-${i}`}>
					{i > 0 && ', '}
					<EntityLink id={artist.id}>{artist.name}</EntityLink>
				</Fragment>
			))}
		</>
	);
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Free text in which known artists/albums are clickable, e.g. "Album • Justice & Grand Theft Auto VI"
 * with the two artists linked. Names the text doesn't contain are ignored.
 */
export function LinkedText({
	text,
	links,
	namesAreArtists
}: Readonly<{
	text: string;
	links?: Link[];
	/** The whole text is a list of artists ("A, B and C", as a mix lists whose music it has), linked or not. */
	namesAreArtists?: boolean;
}>) {
	const known = (links ?? []).filter((l) => l.id && l.name);
	const listed: Link[] = namesAreArtists
		? text
				.split(/, | and | & /)
				.map((name) => name.trim())
				.filter((name) => name.length > 1 && !known.some((l) => l.name === name))
				.map((name) => ({ id: BY_NAME + name, name }))
		: [];
	if (known.length === 0 && listed.length === 0) return <>{text}</>;
	const usable = [...known, ...listed, ...unlinkedArtists(text, known)];

	// Longest names first, so "Tame Impala" wins over a shorter name inside it.
	const names = [...new Set(usable.map((l) => l.name))].sort((a, b) => b.length - a.length);
	const parts = text.split(new RegExp(`(${names.map(escape).join('|')})`));

	return (
		<>
			{parts.map((part, i) => {
				const link = usable.find((l) => l.name === part);
				return link?.id.startsWith(BY_NAME) ? (
	<ArtistByName key={`${part}-${i}`} name={part}>
		{part}
	</ArtistByName>
) : link ? (
	<EntityLink key={`${part}-${i}`} id={link.id}>
		{part}
	</EntityLink>
) : (
					<Fragment key={`${part}-${i}`}>{part}</Fragment>
				);
			})}
		</>
	);
}
