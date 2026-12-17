'use client';

import '@fontsource/hanken-grotesk';
import { ChakraProvider, extendTheme } from '@chakra-ui/react';
import { Provider as JotaiProvider } from 'jotai';
import AppWrapper from '../components/general/AppWrapper';
import { floatingSurface } from '../util/surface';

const config = {
	initialColorMode: 'dark',
	useSystemColorMode: false
};

const fonts = {
	heading: 'Hanken Grotesk',
	body: 'Hanken Grotesk'
};

const theme = extendTheme({
	config,
	fonts,
	styles: {
		global: () => ({
			body: {
				bg: '#000000'
			}
		})
	},
	components: {
		// Chakra draws toasts with its Alert: the icon keeps its status colour, the surface is the app's.
		Alert: {
			variants: {
				subtle: {
					container: { ...floatingSurface, px: '16px', py: '12px' },
					title: { fontWeight: 600 }
				}
			}
		}
	},
	shadows: {
		outline: `0 0 0 2px #ffffff10`
	}
});

export default function RootLayout({
	children
}: Readonly<{
	children: React.ReactNode;
}>) {
	return (
		<html
			lang='en'
			style={{
				width: '100%',
				height: '100%',
				scrollBehavior: 'smooth',
				userSelect: 'none',
				WebkitTapHighlightColor: 'transparent',
				overflowX: 'hidden',
				// The page itself never scrolls (the lists inside it do), so pulling it must not bounce or refresh it.
				overscrollBehavior: 'none'
			}}
		>
			<head>
				<title>Harmony</title>
				{/* The page shrinks to what is left when the on-screen keyboard opens, instead of being covered by it. */}
				<meta name='viewport' content='interactive-widget=resizes-content' />
				<style>
					{`::-webkit-scrollbar{width:6px;z-index:100000}::-webkit-scrollbar-track{border-radius:10px}::-webkit-scrollbar-track:hover{background-color:#FFFFFF05}::-webkit-scrollbar-thumb{border-radius:10px;background-color:#FFFFFF10}::-webkit-scrollbar-thumb:hover{background-color:#FFFFFF20}; html,body,*{scrollbar-gutter:stable;} @supports not selector(::-webkit-scrollbar){*{scrollbar-width:thin;scrollbar-color:#FFFFFF18 transparent}} @supports (-moz-orient:inline){*{backdrop-filter:none !important} .chakra-popover__content,.chakra-alert{background:#1c1c1cf5 !important}}`}
				</style>
			</head>
			<body style={{ width: '100%', height: '100%', overflowX: 'hidden', overscrollBehavior: 'none' }}>
				<JotaiProvider>
					<ChakraProvider theme={theme}>
						<AppWrapper>{children}</AppWrapper>
					</ChakraProvider>
				</JotaiProvider>
			</body>
		</html>
	);
}
