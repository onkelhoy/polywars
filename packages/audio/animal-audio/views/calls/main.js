import { AudioMixer } from '@papit/audio';
import { PRESETS } from '@polywar/animal';
import { AnimalAudio } from '@polywar/animal-audio';

const mixer = new AudioMixer();
const audio = new AnimalAudio({ mixer });
const ids = Object.keys(PRESETS).filter(id => PRESETS[id].voice);
audio.preload(ids);
audio.setListener([0, 0, 0], [0, 0, -1]);
let n = 0;
for (const id of ids) {
    const row = document.createElement('div');
    row.append(id + ' ');
    for (const kind of ['idle', 'alarm', 'angry', 'hurt', 'death', 'young']) {
        const b = document.createElement('button');
        b.textContent = kind;
        b.onclick = () => {
            mixer.context.resume?.();
            const d = +document.querySelector('#dist').value, size = PRESETS[id].body.size;
            audio.play({ id: ++n, x: 0, y: 0, z: -d, young: document.querySelector('#young').checked, preset: { id }, body: { size: typeof size === 'number' ? size : size[1] } }, kind, PRESETS[id].voice.range);
        };
        row.append(b);
    }
    document.querySelector('#list').append(row);
}
