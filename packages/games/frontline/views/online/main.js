// Online: the lobby (@polywar/lobby) lists games. Hosting opens play, which hosts the game once its world stands
// (so the host never reloads mid game). Joining: the game's setup rides in its meta, we drop off (suspend) and play
// resumes the game with the host's world.
import { connect } from '@polywar/net';
import '@polywar/lobby';

const $ = s => document.querySelector(s);
const net = window.net = connect();
const lobby = $('pw-lobby');
const setup = () => ({ world: $('#code').value, mode: $('#mode').value });
const play = (params, world) => { location.href = `../play/?${new URLSearchParams(params)}#${world ?? ''}`; };
lobby.net = net;
lobby.meta = setup();
for (const id of ['code', 'mode']) $('#' + id).onchange = () => { lobby.meta = setup(); };
$('#host').onclick = () => { const s = setup(); play({ mode: s.mode, host: net.profile?.name ?? 'host' }, s.world); };
net.on('game', game => {
    if (!game) return;
    const meta = game.info?.meta ?? {};
    // hosted from the lobby's own form: hand it to play instead
    if (game.isHost) { game.leave(); const s = setup(); play({ mode: s.mode, host: net.profile?.name ?? 'host' }, s.world); return; }
    game.suspend();
    play({ mode: meta.mode ?? 'war', game: game.code }, meta.world);
});
net.start();
