import '@polywar/viewport';
import { connect } from '@polywar/net';
import { MenuMusic } from '@polywar/menu';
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
menu.addEventListener('play', e => {
    window.music.stop(); out.textContent = 'play ' + JSON.stringify({ ...e.detail, game: e.detail.game?.code }); });
menu.addEventListener('camp', () => { out.textContent = 'camp'; });
