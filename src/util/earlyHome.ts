// The first request for Home's feed, made by a script in the page's head: it is then on its way while the app's own code is
// still being downloaded, instead of waiting for it.

import type { Home } from './api';

type Early = { url: string; home: Promise<Home | null> };

const API = process.env.NODE_ENV === 'development' ? 'http://localhost:4004' : 'https://harmony-api.tnfangel.com';

/**
 * Not where the feed would come from somewhere else (inside Discord, or the desktop app, which may have an account), nor
 * where the address opens a page instead. The address asked for has to be the one `api.content.getHome` makes.
 */
export const EARLY_HOME_SCRIPT = `try{var q=new URLSearchParams(location.search);if(!window.api&&!q.has('frame_id')&&!['artist','album','playlist','song','library'].some(function(k){return q.has(k)})){var g=navigator.languages.map(function(l){var m=/-([A-Z]{2})$/.exec(l);return m&&m[1]}).find(Boolean),u='${API}/api/content/home?'+(g?'gl='+g:'');window.__harmonyHome={url:u,home:fetch(u).then(function(r){return r.ok?r.json():null}).catch(function(){return null})};['https://yt3.googleusercontent.com','https://lh3.googleusercontent.com'].forEach(function(h){var l=document.createElement('link');l.rel='preconnect';l.href=h;document.head.appendChild(l)})}}catch(e){}`;

/** The answer to that request, if it was for this address. Once only: asking again later is for a fresh one. */
export function takeEarlyHome(url: string): Promise<Home | null> | null {
	const holder = window as { __harmonyHome?: Early };
	const early = holder.__harmonyHome;
	holder.__harmonyHome = undefined;
	return early?.url === url ? early.home : null;
}
