'use client';

import '@fontsource/hanken-grotesk';
// The bolder weights too, or the browser makes them up by smearing the regular one.
import '@fontsource/hanken-grotesk/600.css';
import '@fontsource/hanken-grotesk/700.css';
import '@fontsource/hanken-grotesk/800.css';
import { ChakraProvider, extendTheme } from '@chakra-ui/react';
import { MotionConfig } from 'framer-motion';
import { Provider as JotaiProvider } from 'jotai';
import AppWrapper from '../components/general/AppWrapper';
import { EARLY_HOME_SCRIPT } from '../util/earlyHome';
import { MOTION_OK } from '../util/motion';
import { floatingSurface } from '../util/surface';

// Fetched along with the page. Left to the stylesheet, a weight is only asked for once text using it is drawn, and that
// text (the mood tags, for one) changes width when it arrives.
const FONTS = [
	new URL('@fontsource/hanken-grotesk/files/hanken-grotesk-latin-400-normal.woff2', import.meta.url),
	new URL('@fontsource/hanken-grotesk/files/hanken-grotesk-latin-600-normal.woff2', import.meta.url),
	new URL('@fontsource/hanken-grotesk/files/hanken-grotesk-latin-700-normal.woff2', import.meta.url),
	new URL('@fontsource/hanken-grotesk/files/hanken-grotesk-latin-800-normal.woff2', import.meta.url)
];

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
		// Buttons give a little under the pointer. Not `_active`: that also holds for a button whose menu is open.
		Button: {
			baseStyle: {
				[MOTION_OK]: { '&:active:not(:disabled)': { transform: 'scale(0.95)' } }
			}
		},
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
			// The head script sets which placeholders Home draws, before React has seen the page.
			suppressHydrationWarning
			style={{
				width: '100%',
				height: '100%',
				scrollBehavior: 'smooth',
				userSelect: 'none',
				WebkitTapHighlightColor: 'transparent',
				// Black from the first paint: the theme's own background only arrives once the scripts have run.
				backgroundColor: '#000000',
				colorScheme: 'dark',
				overflowX: 'hidden'
			}}
		>
			<head>
				<title>Harmony</title>
				<link rel='icon' href='/favicon.ico?v=2' sizes='any' />
				<link rel='apple-touch-icon' href='/icon.png?v=2' />
				{FONTS.map((font) => (
					<link key={font.pathname} rel='preload' as='font' type='font/woff2' href={font.pathname} crossOrigin='anonymous' />
				))}
				{/* The page shrinks to what is left when the on-screen keyboard opens, instead of being covered by it. */}
				<meta name='viewport' content='interactive-widget=resizes-content' />
				<script dangerouslySetInnerHTML={{ __html: EARLY_HOME_SCRIPT }} />
				{/* Before the page is drawn: the kinds of shelf Home had last time, for its placeholders to match. */}
				<script
					dangerouslySetInnerHTML={{
						__html: `try{var s=localStorage.getItem('harmony-home-shape')||'';for(var i=0;i<2;i++){var c=s[i]||'c',r=document.documentElement;r.setAttribute('data-shelf'+i,c.toLowerCase()==='s'?'s':'c');r.style.setProperty('--shelf-sk-'+i,c!==c.toLowerCase()?'18px':'0px')}}catch(e){}`
					}}
				/>
				<style>
					{`.shelf-sk-0-song,.shelf-sk-1-song{display:none}html[data-shelf0=s] .shelf-sk-0-song,html[data-shelf1=s] .shelf-sk-1-song{display:block}html[data-shelf0=s] .shelf-sk-0-card,html[data-shelf1=s] .shelf-sk-1-card{display:none} @property --sf-start{syntax:'<length>';inherits:false;initial-value:0px} @property --sf-end{syntax:'<length>';inherits:false;initial-value:0px} ::-webkit-scrollbar{width:6px;z-index:100000}::-webkit-scrollbar-track{border-radius:10px}::-webkit-scrollbar-track:hover{background-color:#FFFFFF05}::-webkit-scrollbar-thumb{border-radius:10px;background-color:#FFFFFF10}::-webkit-scrollbar-thumb:hover{background-color:#FFFFFF20}; html,body,*{scrollbar-gutter:stable;} @supports not selector(::-webkit-scrollbar){*{scrollbar-width:thin;scrollbar-color:#FFFFFF18 transparent}} @supports (-moz-orient:inline){*{backdrop-filter:none !important} .chakra-popover__content:not(.keep-blur),.chakra-alert{background:#1c1c1cf5 !important} .keep-blur{backdrop-filter:blur(24px) saturate(1.3) !important}}`}
				</style>
			</head>
			<body style={{ width: '100%', height: '100%', overflowX: 'hidden' }}>
				<JotaiProvider>
					<ChakraProvider theme={theme}>
						{/* Whoever asked their system for less motion gets the fades without the movement. */}
						<MotionConfig reducedMotion='user'>
							<AppWrapper>{children}</AppWrapper>
						</MotionConfig>
					</ChakraProvider>
				</JotaiProvider>
			</body>
		</html>
	);
}
