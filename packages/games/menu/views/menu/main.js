import '@polywar/viewport';
import { connect } from '@polywar/net';
import '@polywar/menu';
import { menuScene } from './scene.js';

const $ = s => document.querySelector(s);
const menu = $('pw-menu'), out = $('#out');
menu.net = window.net = connect();
window.net.start();
const t0 = performance.now();
const background = window.background = await menuScene($('pw-viewport'));
window.loaded = performance.now() - t0;
menu.addEventListener('screen', e => background.pick(e.detail === 'start' ? 'start' : e.detail === 'mode' ? 'explore' : menu.mode));
menu.addEventListener('play', e => { out.textContent = 'play ' + JSON.stringify({ ...e.detail, game: e.detail.game?.code }); });
menu.addEventListener('camp', () => { out.textContent = 'camp'; });
