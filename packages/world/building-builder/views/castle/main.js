import '@polywar/gallery';
import { CASTLE_DEFAULTS, CASTLE_STYLES, CASTLE_TRI_KEYS, castle, castleSource, compose, randomSeed, variant } from '@polywar/building-builder';

const $ = s => document.querySelector(s);
const gallery = $('pw-gallery');
const form = $('#settings');
const settings = structuredClone(CASTLE_DEFAULTS);

const range = (k, max) => `<label class="range">${k} <span><input name="${k}0" type="number" min="1" max="${max}" value="${settings[k][0]}"> – <input name="${k}1" type="number" min="1" max="${max}" value="${settings[k][1]}"></span></label>`;
const select = (k, options) => `<label>${k} <select name="${k}">${options.map(o => `<option ${o === settings[k] ? 'selected' : ''}>${o}</option>`).join('')}</select></label>`;
form.innerHTML = select('style', CASTLE_STYLES) + range('size', 80) + range('sides', 10) + range('rings', 2)
    + `<label>scale <input name="scale" type="number" step=".1" value="${settings.scale}"></label>`
    + CASTLE_TRI_KEYS.map(k => select(k, ['off', 'on', 'random'])).join('');
function readForm() {
    const d = new FormData(form);
    for (const k of ['size', 'sides', 'rings']) settings[k] = [Number(d.get(k + '0')), Number(d.get(k + '1'))];
    settings.style = d.get('style');
    settings.scale = Number(d.get('scale'));
    for (const k of CASTLE_TRI_KEYS) settings[k] = d.get(k);
}

let ticket = 0;
async function generate() {
    readForm();
    const seed = Number($('#seed').value) >>> 0, n = Number($('#count').value), mine = ++ticket;
    location.hash = seed;
    const source = castleSource($('#base').value);
    const items = await Promise.all(Array.from({ length: n * n }, async (_, i) => {
        const s = variant(seed, i), c = castle(settings, s), gltf = await compose(c.pieces, source);
        const f = c.features;
        return { name: `${i + 1} · ${s}`, group: 'castle', kind: 'model', gltf, note: `${f.style} r${f.radius} · ${f.sides} sides · ${f.rings} ring · ${CASTLE_TRI_KEYS.filter(k => f[k] === true).join(' ')}` };
    }));
    if (mine !== ticket) return;
    gallery.items = items;
    const missing = [...new Set(items.flatMap(i => i.gltf.missing))];
    $('#info').value = `${items.length} castles` + (missing.length ? ` · missing: ${missing.join(', ')}` : '');
}

$('#dice').onclick = () => { $('#seed').value = randomSeed(); generate(); };
$('#generate').onclick = generate;
form.onchange = generate;
$('#count').onchange = generate;
$('#base').onchange = generate;
$('#seed').value = Number(location.hash.slice(1)) || randomSeed();
generate();
