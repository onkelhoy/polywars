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
// game pages per mode (phase 4: one package per mode)
const PAGES = { warfare: '/packages/games/warfare/views/warfare/', hunt: '/packages/games/hunt/views/hunt/', explore: '/packages/games/explore/views/explore/' };
menu.addEventListener('play', async e => {
    window.music.stop();
    const page = PAGES[e.detail.mode] + (e.detail.online ? `?host=${encodeURIComponent(window.net.profile?.name ?? 'host')}` : '');
    // online: the play page hosts once its world stands (players join while it runs)
    location.href = await playUrl(e.detail.settings, e.detail.mode, page);
});
// joined from the online list: drop off (suspend), the play page resumes the game with the host's world
menu.addEventListener('game', e => {
    const game = e.detail;
    if (!game) return;
    window.music.stop();
    const meta = game.info?.meta ?? {};
    if (game.isHost) { game.leave(); menu.go('setup'); return; }   // hosted from the lobby's own form: use the setup screen
    game.suspend();
    location.href = `${PAGES.warfare}?game=${game.code}#${meta.world ?? ''}`;
});
// dev server: package views; published site (bin/site.mjs): camp/ beside the menu
window.guns = import('@polywar/weapons').then(m => { menu.guns = Object.entries(m.GUNS).map(([id, g]) => ({ id, name: g.name ?? id })).sort((a, b) => a.name.localeCompare(b.name)); }).catch(() => {});
const DEV = location.pathname.includes('/packages/');
menu.addEventListener('camp', () => { window.music.stop(); location.href = DEV ? '/packages/games/camp/views/camp/' : 'camp/'; });
