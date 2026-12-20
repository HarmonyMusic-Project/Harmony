'use client';

import { Text } from '@chakra-ui/react';
import { Fragment, type ReactNode } from 'react';
import { useNav } from '../../hooks/useNav';
import type { Link } from '../../types/pages';
import { isLocalId } from '../../util/localFiles';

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
export function LinkedText({ text, links }: Readonly<{ text: string; links?: Link[] }>) {
	const usable = (links ?? []).filter((l) => l.id && l.name);
	if (usable.length === 0) return <>{text}</>;

	// Longest names first, so "Tame Impala" wins over a shorter name inside it.
	const names = [...new Set(usable.map((l) => l.name))].sort((a, b) => b.length - a.length);
	const parts = text.split(new RegExp(`(${names.map(escape).join('|')})`));

	return (
		<>
			{parts.map((part, i) => {
				const link = usable.find((l) => l.name === part);
				return link ? (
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
