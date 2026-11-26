import { AudioMixer } from '@papit/audio';
import { FootstepAudio } from '@polywar/footstep-audio';

const $ = s => document.querySelector(s);
const mixer = new AudioMixer();
let steps, last = performance.now(), air = 0;
$('#start').onclick = () => { mixer.unlock(); steps ??= new FootstepAudio({ mixer }); window.steps = steps; };
$('#jump').onclick = () => { air = 1; };
for (const i of document.querySelectorAll('input')) { i.nextElementSibling.textContent = i.value; i.oninput = () => i.nextElementSibling.textContent = i.value; }
const tick = now => {
    const dt = Math.min(.1, (now - last) / 1000); last = now;
    air = Math.max(0, air - dt);
    steps?.update(dt, { speed: +$('#speed').value, grounded: air <= 0, wet: +$('#wet').value });
    requestAnimationFrame(tick);
};
requestAnimationFrame(tick);
