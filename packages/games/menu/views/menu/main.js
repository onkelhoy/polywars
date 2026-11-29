import '@polywar/viewport';
import { connect } from '@polywar/net';
import { MenuMusic, playUrl } from '@polywar/menu';
import { menuScene } from './scene.js';

const $ = s => document.querySelector(s);
const menu = $('pw-menu'), out = $('#out');
menu.net = window.net = connect();
const SONGS = ['March of Resolve', 'March of the Brave'].map(n => `/assets/audio/songs/menu/${encodeURIComponent(n)}.mp3`);
menu.music = window.music = new MenuMusic(SONGS);
window.net.start();
const t0 = performance.now();
const background = window.background = await menuScene($('pw-viewport'));
window.loaded = performance.now() - t0;
menu.addEventListener('screen', e => background.pick(e.detail === 'start' ? 'start' : e.detail === 'mode' ? 'explore' : menu.mode));
// game pages per mode (phase 4 gives each mode its own page; till then frontline play with its own mode names)
const PAGES = { warfare: '/packages/games/frontline/views/play/?mode=war', hunt: '/packages/games/frontline/views/play/?mode=hunter', explore: '/packages/games/frontline/views/play/?mode=walk' };
menu.addEventListener('play', async e => {
    window.music.stop();
    if (!e.detail.online) { location.href = await playUrl(e.detail.settings, e.detail.mode, PAGES[e.detail.mode]); return; } out.textContent = 'play ' + JSON.stringify({ ...e.detail, game: e.detail.game?.code }); });
menu.addEventListener('camp', () => { out.textContent = 'camp'; });
