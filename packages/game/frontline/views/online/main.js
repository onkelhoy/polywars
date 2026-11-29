// Online: host / join (@polywar/lobby), wait in the room (@polywar/room). The host's setup rides on the game (`meta`);
// on start every player opens the play view with it. Rough: the play view doesn't sync players yet (each plays alone).
import { connect } from '@polywar/net';
import '@polywar/lobby';
import '@polywar/room';

const $ = s => document.querySelector(s);
const net = window.net = connect();
const lobby = $('pw-lobby'), room = $('pw-room');
const setup = () => ({ world: $('#code').value, mode: $('#mode').value });
lobby.net = net;
lobby.meta = setup();
for (const id of ['code', 'mode']) $('#' + id).onchange = () => { lobby.meta = setup(); };
net.on('game', game => {
    lobby.hidden = !!game;
    room.hidden = !game;
    $('#setup').hidden = !!game;
    room.game = game;
});
room.addEventListener('start', e => {
    const game = e.detail.game, meta = game.info?.meta ?? setup();
    game.suspend();
    location.href = `../play/?${new URLSearchParams({ mode: meta.mode ?? 'war', game: game.code })}#${meta.world ?? ''}`;
});
room.addEventListener('end', e => { $('#out').value = `game ended: ${e.detail}`; });
net.start();
