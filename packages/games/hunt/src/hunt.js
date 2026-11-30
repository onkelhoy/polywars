// Hunt: lots of wild game, a rifle + binoculars (B), goals ("hunt 3 deer"), kill tally + trophy list (Tab).
// Animals flee shots, predators attack (session wildlife). M map.
import { session, worldMap, introCard } from '@polywar/session';
import { Optic } from '@polywar/viewmodel';
import { Model } from '@polywar/renderer';
import { Matrix4 } from '@papit/matrix';

/** the binoculars drawn in the hands (camp desk model), moved so the eyepieces sit at the origin */
const GLASS = '/assets/models/props/camp/binoculars-1.glb', GLASS_AT = Matrix4.create([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -.033, 0, 1]);

/** wild groups per kind at "normal" (setup.amount scales it) */
const WILD = { deer: 30, wolf: 8, fox: 12, goose: 10, goat: 8 };
const AMOUNT = { few: .5, normal: 1, many: 2 };
/** the goals, in order: kind + count */
export const GOALS = [
    { kind: 'deer', n: 3, text: 'hunt 3 deer' },
    { kind: 'fox', n: 2, text: 'hunt 2 foxes' },
    { kind: 'goose', n: 2, text: 'shoot 2 geese' },
    { kind: 'wolf', n: 1, text: 'take down a wolf' },
    { kind: 'goat', n: 2, text: 'hunt 2 wild goats' },
];

/** setup: the menu's (readSetup): amount, predators */
export async function hunt(setup = {}, goals = GOALS) {
    const k = AMOUNT[setup.amount] ?? 1, wild = {};
    for (const [id, n] of Object.entries(WILD)) if (setup.predators !== false || id !== 'wolf') wild[id] = Math.round(n * k);
    const s = await session({ title: 'hunt', mode: 'hunt', wild, guns: ['kar98k', 'm1911'], help: '<b>B</b> binoculars · <b>Tab</b> trophies · <b>M</b> map', world: setup.world });
    const { player, fauna, hud } = s;
    // binoculars: B raises / lowers
    let glass = false;
    s.key('b', () => { glass = !glass; player.lookThrough(glass ? new Optic({ zoom: 7, handheld: true }) : undefined); });
    const glassModel = await Model.load(s.gl, GLASS).catch(e => console.warn('binoculars', e));
    if (glassModel) s.add({ draw(camera) { const m = player.binocularsAt(camera); if (m) glassModel.draw(s.renderer, m.multiply(GLASS_AT)); } });
    // tally + trophies
    const tally = {}, trophies = [];
    let goal = 0, news = '', newsTime = 0;
    const say = t => { news = t; newsTime = 5; };
    if (fauna) fauna.onkill = a => {
        const kind = a.preset.id, d = Math.round(Math.hypot(a.x - player.mover.feet[0], a.z - player.mover.feet[2]));
        tally[kind] = (tally[kind] ?? 0) + 1;
        trophies.push({ kind, male: a.sex === 'male' && !a.young, young: !!a.young, mass: Math.round(a.body.mass), distance: d });
        say(`${kind}${a.sex === 'male' && !a.young ? ' (male)' : ''} down · ${d} m`);
        const g = goals[goal];
        if (g && (tally[g.kind] ?? 0) >= g.n) { goal++; say(goals[goal] ? `goal done! next: ${goals[goal].text}` : 'all goals done!'); }
    };
    const list = document.createElement('pre');
    list.style.cssText = 'position:fixed;right:22px;top:60px;margin:0;padding:10px 14px;background:#101418d9;color:#eee;font:12px monospace;border-radius:6px;display:none;z-index:2';
    document.body.append(list);
    s.key('tab', e => { e.preventDefault(); list.style.display = list.style.display === 'none' ? 'block' : 'none'; });
    const map = s.map = worldMap(s);
    // intro card (12.9): goal + keys, "?" again
    const intro = s.intro = introCard({ title: 'hunt', goal: `Track and shoot game: ${goals.map(g => g.text).slice(0, 3).join(', ')}.`, keys: [['B', 'binoculars: spot game and tracks'], ['click', 'fire · R reload'], ['Tab', 'trophies'], ['M', 'map']] });
    let shown = false;
    s.key('m', () => map.toggle());
    s.tick(dt => {
        newsTime -= dt;
        const g = goals[goal];
        if (!shown) { shown = true; intro.show(); }
        hud.goal.value = g ? `Hunt: ${g.text} · ${Math.min(g.n, tally[g.kind] ?? 0)} / ${g.n} · find tracks with B` : 'Hunt: all goals done · free hunt';
        if (list.style.display !== 'none') list.textContent = `trophies (${trophies.length})\n` + (trophies.map(t => `${t.kind}${t.male ? ' ♂' : ''}${t.young ? ' young' : ''} · ${t.mass} kg · ${t.distance} m`).join('\n') || 'none yet');
    });
    hud.line = () => `${fauna ? fauna.kills : 0} down · ${fauna ? fauna.sim.animals.filter(a => a.alive && !a.preset.farm).length : 0} animals${newsTime > 0 ? '\n' + news : ''}`;
    Object.defineProperty(s, "goal", { get: () => goals[goal] });
    return Object.assign(s, { tally, trophies });
}
