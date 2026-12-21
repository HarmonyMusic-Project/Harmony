import { Flex, Heading } from '@chakra-ui/react';
import Arrive from '../general/Arrive';
import type { SearchResult } from '../../types/SearchResult';
import { ContentType } from '../../types/content/ContentType';
import ContentItem from '../general/content/ContentItem';

export default function ContentList({ items, hideHeadings }: { items: SearchResult[]; hideHeadings?: boolean }) {
	const entries = Object.entries(Object.groupBy(items, ({ type }) => type));

	return (
		<Flex direction='column' w='100%' h='fit-content' gap='0px'>
			{entries.map(([type, results], i) => (
				<Arrive key={'results-' + type + i} delay={Math.min(i, 6) * 0.04}>
					<Flex direction='column' w='100%' h='fit-content' gap='10px' pb={i < entries.length - 1 ? '20px' : 0}>
						{!hideHeadings && (
							<Heading size='md'>
								{(type as any as ContentType) == ContentType.Song
									? 'Featured'
									: ContentType[type as any as ContentType] + 's'}
							</Heading>
						)}
						<Flex w='100%' h='fit-content' gap='20px' zIndex={1} direction='column'>
							{results?.map((result, i) => (
								<ContentItem item={result} key={result.id + i} />
							))}
						</Flex>
					</Flex>
				</Arrive>
			))}
		</Flex>
	);
}
