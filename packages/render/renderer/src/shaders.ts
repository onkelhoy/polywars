import { LIGHTS_GLSL } from "@polywar/light";
import { FOG_GLSL } from "@polywar/fog";
import { SHADOW_GLSL } from "@polywar/shadows";
import { SKINNING_GLSL } from "@papit/game-mesh";
import { TEXTURED_FRAGMENT_GLSL, TEXTURED_VERTEX_GLSL } from "@polywar/textured";

const vertex = (skin: boolean) => `#version 300 es
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 normal;
layout(location = 2) in vec4 color;
${skin ? SKINNING_GLSL : ""}
${TEXTURED_VERTEX_GLSL}
uniform mat4 model, view, projection;
out vec3 vNormal;
out vec4 vColor;
out vec3 vWorld;
void main() {
    mat4 m = model${skin ? " * skinMatrix()" : ""};
    vec4 world = m * vec4(position, 1.0);
    vWorld = world.xyz;
    vNormal = mat3(m) * normal;
    vColor = color;
    texturedVertex();
    gl_Position = projection * view * world;
}`;

/**
 * Instanced static meshes: `model` is the part's model space matrix, per instance 6 `x y z scale` and 7 `yaw tint sway _`.
 * Sway bends the top along `wind.xy` (strength `wind.z`), more the higher (`swayHeight` model units = full);
 * past `fade.x` metres instances shrink away until `fade.y`.
 */
/** wall paints (linear), index = |instance extra.w| - 1001: plaster, ochre, rose, sky, white, sage, salmon, sand, lilac, mint */
export const PAINTS: [number, number, number][] = [[.94, .89, .82], [.86, .66, .32], [.88, .6, .56], [.66, .74, .82], [.97, .96, .93], [.7, .76, .6], [.9, .55, .42], [.9, .8, .6], [.76, .68, .8], [.68, .82, .74]];
const instanced = `#version 300 es
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 normal;
layout(location = 2) in vec4 color;
layout(location = 6) in vec4 instance;
layout(location = 7) in vec4 extra;
${TEXTURED_VERTEX_GLSL}
uniform mat4 model, view, projection;
uniform vec3 wind, eye;
uniform vec2 fade;
uniform float time, swayHeight;
uniform bool billboard;
const vec3 PAINTS[10] = vec3[10](${PAINTS.map(c => `vec3(${c.map(v => v.toFixed(3)).join(", ")})`).join(", ")});
out vec3 vNormal;
out vec4 vColor;
out vec3 vWorld;
void main() {
    vec4 local = model * vec4(position, 1.0);
    // extra.w: negative = mirror (x flipped, kit pieces); |w| >= 1000: |w| - 1001 = wall paint index (1000 = none); other values free (ecosystem)
    float flip = extra.w < 0.0 ? -1.0 : 1.0;
    int paint = abs(extra.w) >= 1000.0 ? int(abs(extra.w) + .5) - 1001 : -1;
    local.x *= flip;
    // billboard: the model's +z turns to the eye (cards), else the instance yaw
    vec2 toEye = eye.xz - instance.xz;
    float yaw = billboard ? atan(toEye.x, toEye.y) : extra.x;
    float c = cos(yaw), s = sin(yaw);
    float shrink = fade.y > 0.0 ? 1.0 - smoothstep(fade.x, fade.y, length(instance.xyz - eye)) : 1.0;
    vec3 p = local.xyz * instance.w * shrink;
    vec3 r = vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
    float h = clamp(local.y / max(swayHeight, 1e-3), 0.0, 1.0);
    float phase = dot(instance.xz, vec2(.37, .21));
    r.xz += wind.xy * extra.z * wind.z * h * h * (.6 + .4 * sin(time * 1.7 + phase)) * instance.w;
    vec4 world = vec4(r + instance.xyz, 1.0);
    vWorld = world.xyz;
    vec3 n = mat3(model) * normal;
    n.x *= flip;
    // mirrored faces turn their back to the eye: the fragment shader flips back faces, so hand it the flipped normal
    vNormal = vec3(n.x * c + n.z * s, n.y, -n.x * s + n.z * c) * flip;
    if (billboard) vNormal = normalize(vNormal + vec3(0.0, 1.2, 0.0)); // flat cards: light them like a round crown
    vColor = color * vec4(vec3(extra.y), 1.0);
    // wall paint: the kit's pale plaster takes one of the town colours
    if (paint >= 0 && color.r > .85 && color.g > .78 && color.b > .68) vColor.rgb = PAINTS[paint % 10] * extra.y;
    texturedVertex();
    gl_Position = projection * view * world;
}`;

/**
 * Far cards of many models in one call: a unit quad (x -1..1, y 0..1) shaped per instance, always facing the eye.
 * Per instance 6 `x y z scale`, 7 `yaw tint sway far`, 8 `halfWidth bottom top topWidth` (topWidth 1 quad, 0 triangle),
 * 9 `r g b swayHeight`; past `far * (1 - fadePart)` metres instances shrink away until `far`.
 */
const cards = `#version 300 es
layout(location = 0) in vec3 position;
layout(location = 6) in vec4 instance;
layout(location = 7) in vec4 extra;
layout(location = 8) in vec4 shape;
layout(location = 9) in vec4 colour;
${TEXTURED_VERTEX_GLSL}
uniform mat4 view, projection;
uniform vec3 wind, eye;
uniform float time, fadePart;
out vec3 vNormal;
out vec4 vColor;
out vec3 vWorld;
void main() {
    vec2 toEye = eye.xz - instance.xz;
    float yaw = atan(toEye.x, toEye.y), c = cos(yaw), s = sin(yaw);
    vec3 local = vec3(position.x * shape.x * mix(1.0, shape.w, position.y), mix(shape.y, shape.z, position.y), 0.0);
    float far = extra.w;
    float shrink = 1.0 - smoothstep(far * (1.0 - fadePart), far, length(instance.xyz - eye));
    vec3 p = local * instance.w * shrink;
    vec3 r = vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
    float h = clamp(local.y / max(colour.w, 1e-3), 0.0, 1.0);
    float phase = dot(instance.xz, vec2(.37, .21));
    r.xz += wind.xy * extra.z * wind.z * h * h * (.6 + .4 * sin(time * 1.7 + phase)) * instance.w;
    vec4 world = vec4(r + instance.xyz, 1.0);
    vWorld = world.xyz;
    vNormal = normalize(vec3(s, 0.0, c) + vec3(0.0, 1.2, 0.0)); // light them like a round crown
    vColor = vec4(colour.rgb * extra.y, 1.0);
    texturedVertex();
    gl_Position = projection * view * world;
}`;

const fragment = `#version 300 es
precision highp float;
in vec3 vNormal;
in vec4 vColor;
in vec3 vWorld;
${FOG_GLSL}
${SHADOW_GLSL}
uniform vec3 sunDirection, sunColor, sky, ground, eye, lampPosition, lampColor;
uniform float toon, ambient, sunStrength, lampStrength, lampRange;
uniform vec4 tint;
uniform bool unlit, mirrored;
// surface (instanced props): soft toon bands, gloss; all 0 = off
uniform float bands, soft, gloss;
uniform bool surfaced;
out vec4 outColor;
${TEXTURED_FRAGMENT_GLSL}
${LIGHTS_GLSL}
void main() {
    vec4 base = texturedColor(vColor * tint);
    // textured cut-outs (fence mesh, leaves): see-through texels are gone, not blended
    if (mapsOn.x > 0.5 && base.a < 0.5) discard;
    // canvases composite premultiplied alpha
    if (unlit) { vec3 c = pow(base.rgb, vec3(1.0 / 2.2)); outColor = vec4(c * base.a, base.a); return; }
    vec3 n = texturedNormal(normalize(gl_FrontFacing != mirrored ? vNormal : -vNormal), vWorld);
    float sun = max(dot(n, normalize(sunDirection)), 0.0);
    // point lamp, smooth falloff to 0 at lampRange
    vec3 toLamp = lampPosition - vWorld;
    float fall = clamp(1.0 - length(toLamp) / max(lampRange, 1e-4), 0.0, 1.0);
    float lamp = max(dot(n, normalize(toLamp)), 0.0) * fall * fall;
    if (toon > 0.0) { sun = floor(sun * toon + 0.5) / toon; lamp = floor(lamp * toon + 0.5) / toon; }
    else if (bands > 0.0) { float x = sun * bands, f = floor(x), w = max(soft, .001) * .5; sun = (f + smoothstep(.5 - w, .5 + w, x - f)) / bands; }
    // toon shadows (@polywar/shadows): a flat share of the sun gone
    sun *= 1.0 - shadowAt(vWorld, n);
    vec3 hemi = mix(ground, sky, n.y * 0.5 + 0.5) * ambient * texturedAo();
    // small view-facing highlight so dark metal still reads
    vec3 v = normalize(eye - vWorld);
    float spec = pow(max(dot(n, normalize(normalize(sunDirection) + v)), 0.0), 32.0) * 0.25 * sunStrength * texturedSpec();
    // surfaced props: matte unless glossy (no plastic sheen)
    if (surfaced) spec = 0.0;
    // gloss: a soft edged sun highlight, banded like the light
    if (gloss > 0.0) spec += smoothstep(.45, .6, pow(max(dot(n, normalize(normalize(sunDirection) + v)), 0.0), 24.0)) * gloss * sunStrength * step(0.001, sun);
    vec3 lit = base.rgb * (hemi + sunColor * sun * sunStrength + lampColor * lamp * lampStrength + pointLights(vWorld, n, toon)) + sunColor * spec;
    // linear -> sRGB for the screen
    vec3 c = pow(applyFog(lit, vWorld, eye), vec3(1.0 / 2.2));
    outColor = vec4(c * base.a, base.a);
}`;

/**
 * Kit pieces: a full matrix per instance (locations 6..9 = columns), 10 = `tint paint _ _` (paint: wall paint index + 1, 0 none).
 * Mirroring matrices (negative determinant) hand the fragment shader a flipped normal (it flips back faces).
 */
const matrices = `#version 300 es
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 normal;
layout(location = 2) in vec4 color;
layout(location = 6) in vec4 c0;
layout(location = 7) in vec4 c1;
layout(location = 8) in vec4 c2;
layout(location = 9) in vec4 c3;
layout(location = 10) in vec4 extra;
${TEXTURED_VERTEX_GLSL}
uniform mat4 model, view, projection;
const vec3 PAINTS[10] = vec3[10](${PAINTS.map(c => `vec3(${c.map(v => v.toFixed(3)).join(", ")})`).join(", ")});
out vec3 vNormal;
out vec4 vColor;
out vec3 vWorld;
void main() {
    mat4 inst = mat4(c0, c1, c2, c3);
    vec4 world = inst * (model * vec4(position, 1.0));
    vWorld = world.xyz;
    mat3 m = mat3(inst) * mat3(model);
    float flip = determinant(m) < 0.0 ? -1.0 : 1.0;
    vNormal = normalize(m * normal) * flip;
    vColor = color * vec4(vec3(extra.x), 1.0);
    int paint = int(extra.y + .5) - 1;
    if (paint >= 0 && color.r > .85 && color.g > .78 && color.b > .68) vColor.rgb = PAINTS[paint % 10] * extra.x;
    texturedVertex();
    gl_Position = projection * view * world;
}`;

export const SHADERS = {
    mesh: { vertex: vertex(false), fragment },
    skin: { vertex: vertex(true), fragment },
    instanced: { vertex: instanced, fragment },
    matrices: { vertex: matrices, fragment },
    cards: { vertex: cards, fragment },
};
