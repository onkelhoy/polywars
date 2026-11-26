import { AudioMixer } from '@papit/audio';
import { AmbienceAudio } from '@polywar/ambience-audio';

const $ = s => document.querySelector(s);
const mixer = new AudioMixer();
let sound, last = performance.now();
$('#start').onclick = () => {
    mixer.unlock();
    sound ??= new AmbienceAudio({ mixer });
    sound.emitters([
        { name: 'crickets', at: [-10, 0, 3] }, { name: 'crickets', at: [0, 0, -4] }, { name: 'crickets', at: [12, 0, 2] },
        { name: 'frogs', at: [30, 0, 0] }, { name: 'frogs', at: [34, 0, 5], volume: .7 },
    ]);
    window.sound = sound;
};
for (const i of document.querySelectorAll('input')) { i.nextElementSibling.textContent = i.value; i.oninput = () => i.nextElementSibling.textContent = i.value; }
const tick = now => {
    const dt = Math.min(.1, (now - last) / 1000); last = now;
    if (sound)
    {
        const x = +$('#x').value;
        mixer.setListener({ x, y: 1.6, z: 0 }, { x: 0, y: 0, z: -1 });
        Object.assign(sound.state, { hour: +$('#hour').value, rain: +$('#rain').value });
        sound.update(dt, [x, 1.6, 0]);
        const m = sound.mix();
        $('#mix').value = `crickets ${m.crickets.toFixed(2)} · frogs ${m.frogs.toFixed(2)}`;
    }
    requestAnimationFrame(tick);
};
requestAnimationFrame(tick);
