import { connect } from '@polywar/net';
import '@polywar/menu';

const menu = document.querySelector('pw-menu');
const out = document.querySelector('#out');
menu.net = window.net = connect();
window.net.start();
menu.addEventListener('play', e => { out.textContent = 'play ' + JSON.stringify({ ...e.detail, game: e.detail.game?.code }); });
menu.addEventListener('camp', () => { out.textContent = 'camp'; });
