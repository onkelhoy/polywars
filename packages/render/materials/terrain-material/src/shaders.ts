import { UNDER_GLSL } from "@polywar/water";
import { FOG_GLSL } from "@polywar/fog";
import { SHADOW_GLSL } from "@polywar/shadows";
import { BIOMES } from "./types";

const N = BIOMES.length;

const COMMON = `
${FOG_GLSL}
${SHADOW_GLSL}
uniform vec3 sunDirection, sunColor, sky, ground, eye;
uniform float sunStrength, ambient, bands, wrap, steepness;

float toon(float d) {
    if (bands <= 0.0) return clamp(d, 0.0, 1.0);
    return clamp(ceil(d * bands) / bands, 0.0, 1.0);
}

${UNDER_GLSL}
uniform bool eyeUnder;

float lightShift = 0.0; // painted ground: bends the light band edges into patch shapes
vec3 lit(vec3 albedo, vec3 n, vec3 world, float extra) {
    float d = (dot(n, normalize(sunDirection)) + wrap) * steepness + lightShift;
    vec3 hemi = mix(ground, sky, n.y * .5 + .5) * ambient;
    vec3 c = albedo * (hemi + sunColor * sunStrength * toon(d) * (1.0 - shadowAt(world, n))) + sunColor * sunStrength * extra;
    // under water the fog is the water's
    if (eyeUnder) return underFog(c, world, eye);
    return applyFog(c, world, eye);
}
`;

/**
 * Ground attributes: 0 position, 1 normal, 2 data (biome index, slope 0..1, moisture 0..1, temperature 0..1),
 * 3 flow 0..1 (< 0: far ground and chunk walls, smooth and plain; -2: a wall's bottom edge, lowered by `wallDrop`), 4 water surface height (ground below it is under water).
 */
/** value noise + billowy fbm 0..1 (cloud like outlines, watercolour blotches) */
const NOISE = `
float hash2f(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash2f(i), hash2f(i + vec2(1, 0)), f.x), mix(hash2f(i + vec2(0, 1)), hash2f(i + vec2(1, 1)), f.x), f.y);
}
float fbmBake(vec2 p) {
    float v = 0.0, a = .5;
    for (int o = 0; o < 5; o++) { v += vnoise(p) * a; p = mat2(1.6, 1.2, -1.2, 1.6) * p + 17.3; a *= .5; }
    return v / .97;
}`;

/** baked fbm: `NOISE_SPAN` noise units over `NOISE_SIZE` texels */
export const NOISE_SPAN = 256, NOISE_SIZE = 2048;
export const NOISE_VERTEX = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0, 1); }`;
export const NOISE_FRAGMENT = `#version 300 es
precision highp float;
${NOISE}
out vec4 outColor;
void main() { outColor = vec4(fbmBake(gl_FragCoord.xy * ${NOISE_SPAN}.0 / ${NOISE_SIZE}.0), 0, 0, 1); }`;

export const GROUND_VERTEX = `#version 300 es
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 normal;
layout(location = 2) in vec4 data;
layout(location = 3) in float flow;
layout(location = 4) in float surface;
uniform mat4 view, projection;
uniform mat4 model; // identity for the terrain's own chunks; a model's part (drawPart) places it
// chunk walls: bottom edge (flow -2) hangs this many metres below the top
uniform float wallDrop;
out vec3 vWorld, vNormal;
out vec4 vData;
out float vFlow, vSurface;
flat out int vBiome;
flat out float vShade;
float hash2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
    // one random shade per face: the provoking (last) vertex decides it for the whole triangle
    vec3 p = (model * vec4(position, 1.0)).xyz;
    if (flow < -1.5) p.y -= wallDrop;
    vShade = hash2(floor(p.xz * 4.0) + .5);
    vWorld = p;
    vNormal = mat3(model) * normal;
    vData = data;
    vFlow = max(flow, -1.0);
    vSurface = surface;
    vBiome = int(data.x + .5);
    gl_Position = projection * view * vec4(p, 1.0);
}`;

export const GROUND_FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
in vec3 vWorld, vNormal;
in vec4 vData;
in float vFlow, vSurface;
flat in int vBiome;
flat in float vShade;
uniform vec3 palette[${N}];
uniform vec3 rockColor, snowColor;
uniform vec2 rock; // slope, softness
uniform vec3 snow; // height, softness, max slope
uniform float variation, contours, seaLevel;
uniform bool flatShade;
uniform highp usampler2D biomeMap;
uniform vec2 grid; // nodes per side (0: no map), metres
uniform vec3 paint; // border bleed metres (0: mesh borders), wash size metres, wash strength
uniform vec3 wash; // rim, warmth, grain
uniform float pixel; // metres per paint pixel (0: smooth)
uniform vec2 range;
uniform int debug;
uniform float wetness, snowCover; // weather: wet ground darker + sheen, snow lies on flat ground
uniform float burn; // a scorched part (a crater's bowl, drawPart): towards burnt earth
${COMMON}
out vec4 outColor;

${NOISE}
uniform sampler2D pathMap; // painted ways: r cover, g surface (dirt .. gravel)
uniform float pathSize; // metres the path map spans (0: none)
uniform vec3 dirtColor, gravelColor;
uniform sampler2D coverMap; // R grass, G dry, B height, A flowers
uniform float coverSize; // metres the cover map spans (0: none)
uniform vec3 grassColor, grassDry;
uniform vec3 grassPatchColor[2];
uniform vec3 grassPatch[2]; // scale, threshold, softness
uniform vec4 grassLook; // blend, darken, edge, _
uniform sampler2D noiseMap; // fbm baked once (NOISE_FRAGMENT), mirrored every NOISE_SPAN units
/** fbm from the baked texture: one fetch instead of 5 octaves of value noise (phones) */
float fbm(vec2 p) { return texture(noiseMap, p / ${NOISE_SPAN}.0).r; }
uint biomeNode(ivec2 c) { int n = int(grid.x); return texelFetch(biomeMap, clamp(c, ivec2(0), ivec2(n - 1)), 0).r; }
/** biome at a spot, borders pushed about by strokes: the biome with the most bilinear weight wins (hard edge) */
float border; // 0 at a painted biome border .. 1 well inside (set by paintedBiome)
int paintedBiome(vec2 xz, int fallback) {
    border = 1.0;
    if (grid.x < 2.0 || paint.x <= 0.0) return fallback;
    vec2 w = vec2(fbm(xz / paint.y + 3.1), fbm(xz / paint.y + 41.7)) * 2.0 - 1.0;
    vec2 g = ((xz + w * paint.x) / grid.y + .5) * (grid.x - 1.0);
    if (g.x < 0.0 || g.y < 0.0 || g.x > grid.x - 1.0 || g.y > grid.x - 1.0) return fallback;
    ivec2 i = ivec2(floor(g));
    vec2 f = fract(g);
    uint b[4] = uint[4](biomeNode(i), biomeNode(i + ivec2(1, 0)), biomeNode(i + ivec2(0, 1)), biomeNode(i + ivec2(1, 1)));
    float k[4] = float[4]((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
    uint best = b[0];
    float top = -1.0;
    for (int a = 0; a < 4; a++) {
        float sum = 0.0;
        for (int c = 0; c < 4; c++) sum += b[c] == b[a] ? k[c] : 0.0;
        if (sum > top) { top = sum; best = b[a]; }
    }
    // how far the winner leads, in screen pixels: a thin rim along the border
    float lead = (top - .5) * 2.0;
    border = top >= 1.0 ? 1.0 : smoothstep(0.0, fwidth(lead) * 3.0 + 1e-4, lead);
    return int(best);
}

vec3 ramp(float t) { return clamp(vec3(1.5 - abs(4.0 * t - 3.0), 1.5 - abs(4.0 * t - 2.0), 1.5 - abs(4.0 * t - 1.0)), 0.0, 1.0); }

void main() {
    vec3 face = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
    // flow < 0 marks far ground and chunk walls: smooth normal, no face shades
    bool far = vFlow < 0.0;
    vec3 n = flatShade && !far ? face : normalize(vNormal);
    float slope = far ? 0.0 : 1.0 - clamp(face.y, 0.0, 1.0);
    // painting happens on a grid of pixel metre cells: one colour per cell, edges step like pixel art
    bool painted = !far && paint.z > 0.0;
    vec2 cell = painted && pixel > 0.0 ? (floor(vWorld.xz / pixel) + .5) * pixel : vWorld.xz;
    int biome = far ? vBiome : paintedBiome(cell, vBiome);
    vec3 c = palette[biome];
    if (biome > 1 && biome < ${N - 1}) {
        // painted: rock and snow edges are billowy patch edges, hard
        float jag = painted ? fbm(cell / (paint.y * .5) + 7.7) - .5 : 0.0;
        float r = painted ? step(0.0, slope - rock.x + jag * rock.y * 3.0) : smoothstep(rock.x - rock.y, rock.x + rock.y, slope);
        c = mix(c, rockColor, r);
        float s = painted ? step(0.0, vWorld.y - snow.x + jag * snow.y * 3.0) * step(slope, snow.z)
            : smoothstep(snow.x - snow.y, snow.x + snow.y, vWorld.y) * (1.0 - smoothstep(snow.z - .05, snow.z + .05, slope));
        c = mix(c, snowColor, s);
    }
    if (!far) c *= 1.0 + (vShade - .5) * 2.0 * variation;
    // grass ground (cover map R): the terrain colour pulled towards the grass look, patches on top, dry by G
    float grassy = 0.0;
    vec4 cv = vec4(0);
    if (coverSize > 0.0 && !far) {
        cv = texture(coverMap, cell / coverSize + .5);
        float wear = fbm(cell * .3 + 9.1) - .5;
        grassy = step(grassLook.z, cv.r + wear * .3);
        float b = grassLook.x;
        vec3 gc = mix(c, grassColor, b);
        for (int k = 0; k < 2; k++) {
            vec3 q = grassPatch[k];
            if (q.x <= 0.0) continue;
            float v = (fbm(cell * q.x * 3.0 + float(k) * 19.7 + 2.3) - .5) * 1.6 + .5;
            gc = mix(gc, mix(c, grassPatchColor[k], b), smoothstep(q.y - q.z, q.y + q.z, v));
        }
        gc = mix(gc, mix(c, grassDry, b), cv.g);
        c = mix(c, gc * grassLook.y, grassy);
    }
    // painted ways (lanes, paths): dirt / gravel on the ground, edges on the paint cells, worn a little at the rims
    float way = 0.0;
    if (pathSize > 0.0 && !far) {
        vec2 pm = texture(pathMap, cell / pathSize + .5).rg;
        float wear = fbm(cell * .35 + 5.3) - .5;
        way = step(.5, pm.r + wear * .25);
        c = mix(c, mix(dirtColor, gravelColor, step(.5, pm.g)) * (1.0 + wear * .25), way);
    }
    // patches: layered blotches, each overlap one flat colour (deeper and cooler), warm between; optional rims / grain
    if (painted) {
        float deep = 0.0, rim = 0.0;
        for (int l = 0; l < 3; l++) {
            float fl = float(l), v = fbm(cell / (paint.y * (1.0 + fl * .6)) + fl * 11.3 + float(biome) * 3.7), t = .52 + fl * .04;
            float m = step(t, v);
            deep += m;
            rim = max(rim, m * (1.0 - step(t + .03, v)));
        }
        deep /= 3.0;
        vec3 warm = vec3(1.06, 1.0, .9), cool = vec3(.9, .96, 1.04);
        c *= mix(vec3(1), mix(warm, cool, deep), wash.y);
        c *= 1.0 - paint.z * .45 * deep;
        c *= 1.0 - wash.x * .3 * max(rim, 1.0 - step(.5, border));
        lightShift = (fbm(cell / (paint.y * .4) + 23.1) - .5) * .35;
        if (wash.z > 0.0) c *= 1.0 + wash.z * .1 * (vnoise(cell * 3.1) * .6 + vnoise(cell * 9.7) * .4 - .5);
    }

    c = mix(c, vec3(.06, .05, .04), burn);
    // weather: wet darkens (puddle patches darker), snow settles on the flatter ground in patches
    float sheen = 0.0;
    if (!far && wetness > 0.0) {
        float pud = step(.62, fbm(cell * .15 + 31.7)) * (1.0 - smoothstep(.05, .15, slope));
        c *= 1.0 - wetness * (.3 + .25 * pud);
        sheen = wetness * pud * .25;
    }
    if (snowCover > 0.0) {
        float lie = far ? 1.0 : 1.0 - smoothstep(.35, .55, slope);
        float cov = step(1.0 - snowCover, fbm(cell * .08 + 13.1) * .6 + snowCover * .55) * lie;
        c = mix(c, snowColor, cov);
    }

    if (debug == 1) c = palette[biome];
    else if (debug == 2) c = ramp(clamp((vWorld.y - range.x) / max(range.y - range.x, 1e-3), 0.0, 1.0));
    else if (debug == 3) c = ramp(slope);
    else if (debug == 4) c = ramp(vData.z);
    else if (debug == 5) c = ramp(vData.w);
    else if (debug == 6) c = mix(vec3(.15), vec3(.2, .5, 1), sqrt(vFlow));
    else if (debug == 7) c = vec3(cv.r, cv.b, cv.g) * grassy + vec3(.1) * (1.0 - grassy);
    // albedo bake (top down, unlit): what the tufts take their colour from
    if (debug == 8) { outColor = vec4(pow(c, vec3(1.0 / 2.2)), 1.0); return; }

    if (contours > 0.0) {
        float h = vWorld.y / contours, w = fwidth(h);
        c *= mix(.55, 1.0, smoothstep(0.0, w * 1.5, abs(fract(h + .5) - .5)));
    }
    // under water: tinted with depth
    float wet = vSurface - vWorld.y;
    if (wet > 0.0 && debug == 0) {
        c = mix(c, c * underColorAt(wet) * 1.4, 1.0 - exp(-wet * .25));
    }
    vec3 shaded = debug == 0 ? lit(c, n, vWorld, sheen * pow(max(dot(reflect(normalize(vWorld - eye), n), normalize(sunDirection)), 0.0), 24.0)) : c * (.55 + .45 * max(dot(n, normalize(sunDirection)), 0.0));
    outColor = vec4(pow(shaded, vec3(1.0 / 2.2)), 1.0);
}`;

