/** one triangle over the screen, no buffers (gl_VertexID) */
const FULLSCREEN = /* glsl */ `#version 300 es
out vec2 uv;
void main() {
    vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
    uv = p;
    gl_Position = vec4(p * 2. - 1., 0., 1.);
}`;

/** structure tensor per pixel (Sobel over rgb): E F G in rgb (float target) */
const TENSOR = /* glsl */ `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D scene;
uniform vec2 texel;
vec3 at(float x, float y) { return texture(scene, uv + vec2(x, y) * texel).rgb; }
void main() {
    vec3 gx = (-1. * at(-1., -1.) - 2. * at(-1., 0.) - 1. * at(-1., 1.) + 1. * at(1., -1.) + 2. * at(1., 0.) + 1. * at(1., 1.)) / 4.;
    vec3 gy = (-1. * at(-1., -1.) - 2. * at(0., -1.) - 1. * at(1., -1.) + 1. * at(-1., 1.) + 2. * at(0., 1.) + 1. * at(1., 1.)) / 4.;
    color = vec4(dot(gx, gx), dot(gx, gy), dot(gy, gy), 1.);
}`;

/** the colour shift: cool shadows, warm lights, saturation; shared by both filters */
const GRADE = /* glsl */ `
uniform vec3 shadowTint, lightTint;
uniform float shift, saturation, posterize;
vec3 grade(vec3 c) {
    float l = dot(c, vec3(.299, .587, .114));
    c = mix(vec3(l), c, saturation);
    // posterize: light in soft bands (flat painted planes), 0 = off
    if (posterize > 0.) {
        float x = l * posterize, b = (floor(x) + smoothstep(.35, .65, fract(x))) / posterize;
        c *= b / max(l, 1e-3);
    }
    c = mix(c, c * shadowTint, (1. - smoothstep(.1, .55, l)) * shift);
    c = mix(c, c * lightTint, smoothstep(.45, .9, l) * shift);
    return c;
}`;

const HEAD = /* glsl */ `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D scene, tensor;
uniform highp sampler2D depth;
uniform vec2 texel;
uniform float radius, hardness, sharpness, alpha;
uniform int skipSky;
${GRADE}
`;

/** plain Kuwahara: four square quadrants, the one with least variance wins (soft: weighted by variance) */
const PLAIN = HEAD + /* glsl */ `
void main() {
    float d = texture(depth, uv).r;
    gl_FragDepth = d;
    vec4 c0 = texture(scene, uv);
    if (skipSky == 1 && d >= 1.) { color = vec4(grade(c0.rgb), c0.a); return; }
    int r = int(radius);
    vec3 m[4], s[4];
    for (int k = 0; k < 4; k++) { m[k] = vec3(0.); s[k] = vec3(0.); }
    float n = float((r + 1) * (r + 1));
    for (int y = 0; y <= 12; y++) {
        if (y > r) break;
        for (int x = 0; x <= 12; x++) {
            if (x > r) break;
            vec3 a = texture(scene, uv + vec2(-x, -y) * texel).rgb; m[0] += a; s[0] += a * a;
            vec3 b = texture(scene, uv + vec2( x, -y) * texel).rgb; m[1] += b; s[1] += b * b;
            vec3 c = texture(scene, uv + vec2( x,  y) * texel).rgb; m[2] += c; s[2] += c * c;
            vec3 e = texture(scene, uv + vec2(-x,  y) * texel).rgb; m[3] += e; s[3] += e * e;
        }
    }
    vec4 o = vec4(0.);
    for (int k = 0; k < 4; k++) {
        vec3 mean = m[k] / n, v = abs(s[k] / n - mean * mean);
        float w = 1. / (1. + pow(hardness * 1000. * (v.r + v.g + v.b), .5 * sharpness));
        o += vec4(mean * w, w);
    }
    color = vec4(grade(o.rgb / o.w), c0.a);
}`;

/**
 * Anisotropic Kuwahara (Kyprianidis et al., polynomial sector weights): an ellipse turned along the local edge
 * (structure tensor), 8 sectors, variance weighted: brush strokes that follow the shapes.
 */
const ANISO = HEAD + /* glsl */ `
void main() {
    float d = texture(depth, uv).r;
    gl_FragDepth = d;
    vec4 c0 = texture(scene, uv);
    if (skipSky == 1 && d >= 1.) { color = vec4(grade(c0.rgb), c0.a); return; }
    // smoothed tensor (linear taps round the pixel)
    vec3 t = (texture(tensor, uv).rgb * 2. + texture(tensor, uv + vec2(1.5, 1.5) * texel).rgb + texture(tensor, uv + vec2(-1.5, 1.5) * texel).rgb
        + texture(tensor, uv + vec2(1.5, -1.5) * texel).rgb + texture(tensor, uv + vec2(-1.5, -1.5) * texel).rgb) / 6.;
    float E = t.x, F = t.y, G = t.z, D = sqrt(max(0., (E - G) * (E - G) + 4. * F * F));
    float l1 = (E + G + D) / 2., l2 = (E + G - D) / 2.;
    vec2 dir = vec2(l1 - E, -F);
    dir = length(dir) > 0. ? normalize(dir) : vec2(0., 1.);
    float phi = -atan(dir.y, dir.x), A = (l1 + l2) > 0. ? (l1 - l2) / (l1 + l2) : 0.;
    float a = radius * clamp((alpha + A) / alpha, .1, 2.), b = radius * clamp(alpha / (alpha + A), .1, 2.);
    float cp = cos(phi), sp = sin(phi);
    mat2 SR = mat2(cp / a, -sp / b, sp / a, cp / b);
    int mx = int(sqrt(a * a * cp * cp + b * b * sp * sp)), my = int(sqrt(a * a * sp * sp + b * b * cp * cp));
    float zeta = 2. / radius, sinZ = sin(3.14159265 / 8.), eta = (zeta + cos(3.14159265 / 8.)) / (sinZ * sinZ);
    vec4 m[8]; vec3 s[8];
    for (int k = 0; k < 8; k++) { m[k] = vec4(0.); s[k] = vec3(0.); }
    for (int y = -24; y <= 24; y++) {
        if (y < -my || y > my) continue;
        for (int x = -24; x <= 24; x++) {
            if (x < -mx || x > mx) continue;
            vec2 v = SR * vec2(x, y);
            if (dot(v, v) > .25) continue;
            vec3 c = texture(scene, uv + vec2(x, y) * texel).rgb;
            float w[8], z, sum = 0.;
            float vxx = zeta - eta * v.x * v.x, vyy = zeta - eta * v.y * v.y;
            z = max(0., v.y + vxx); w[0] = z * z;
            z = max(0., -v.x + vyy); w[2] = z * z;
            z = max(0., -v.y + vxx); w[4] = z * z;
            z = max(0., v.x + vyy); w[6] = z * z;
            v = .70710678 * vec2(v.x - v.y, v.x + v.y);
            vxx = zeta - eta * v.x * v.x; vyy = zeta - eta * v.y * v.y;
            z = max(0., v.y + vxx); w[1] = z * z;
            z = max(0., -v.x + vyy); w[3] = z * z;
            z = max(0., -v.y + vxx); w[5] = z * z;
            z = max(0., v.x + vyy); w[7] = z * z;
            for (int k = 0; k < 8; k++) sum += w[k];
            float g = exp(-3.125 * dot(v, v)) / max(sum, 1e-5);
            for (int k = 0; k < 8; k++) { float wk = w[k] * g; m[k] += vec4(c * wk, wk); s[k] += c * c * wk; }
        }
    }
    vec4 o = vec4(0.);
    for (int k = 0; k < 8; k++) {
        if (m[k].w <= 0.) continue;
        vec3 mean = m[k].rgb / m[k].w, v = abs(s[k] / m[k].w - mean * mean);
        float w = 1. / (1. + pow(hardness * 1000. * (v.r + v.g + v.b), .5 * sharpness));
        o += vec4(mean * w, w);
    }
    color = vec4(grade(o.w > 0. ? o.rgb / o.w : c0.rgb), c0.a);
}`;

/**
 * Strokes: brush strokes laid out in world space (from depth), so they stick to surfaces. Each surface pixel finds the
 * strokes of the 3x3 cells round it on the face's main plane; the top one covering it wins and paints one flat colour,
 * the scene at the stroke's centre (a nudged hue / value per stroke): hard edged dabs that scramble the colours, no blur.
 * Silhouettes stay crisp (a pixel only takes strokes of its own surface). Far away the cells grow (min `pixels` on
 * screen), two sizes cross faded.
 */
const STROKES = HEAD + /* glsl */ `
uniform mat4 inverseViewProjection, viewProjection;
uniform float size, pixels, jitter, stretch, ragged, amount;
vec3 worldAt(vec2 p) {
    vec4 c = inverseViewProjection * vec4(vec3(p, texture(depth, p).r) * 2. - 1., 1.);
    return c.xyz / c.w;
}
float hash(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }

// one stroke size: rgb + 1 when a stroke covered the pixel
vec4 stroke(vec3 P, vec3 N, float s) {
    vec3 a = abs(N);
    float axis = a.x > a.y && a.x > a.z ? 0. : a.y > a.z ? 1. : 2.;
    vec3 U = axis == 0. ? vec3(0., 0., 1.) : vec3(1., 0., 0.), V = axis == 1. ? vec3(0., 0., 1.) : vec3(0., 1., 0.);
    vec2 q = vec2(dot(P, U), dot(P, V)) / s;
    vec2 base = floor(q);
    float best = -1.; vec2 centre; vec3 seed; vec2 local;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
        vec3 cell = vec3(base + vec2(i, j), axis * 17. + s * 3.1);
        vec2 c = cell.xy + .5 + (vec2(hash(cell), hash(cell + 7.7)) - .5) * .9;
        float t = hash(cell + 3.3) * 6.2832, ct = cos(t), st = sin(t);
        vec2 d = q - c, l = vec2(ct * d.x + st * d.y, -st * d.x + ct * d.y) / vec2(.55 * stretch, .55);
        // ragged ends: bristles of different length
        float tip = abs(l.x) + ragged * (hash(vec3(floor(l.y * 7.), cell.xy)) - .5);
        if (tip > 1. || abs(l.y) > 1. - .25 * l.x * l.x) continue;
        float top = hash(cell + 11.1);
        if (top > best) { best = top; centre = c; seed = cell; local = l; }
    }
    if (best < 0.) return vec4(0.);
    // the colour at the stroke's centre, if that point is on this surface (else the pixel's own)
    vec3 W = P + (U * (centre.x - q.x) + V * (centre.y - q.y)) * s;
    vec4 clip = viewProjection * vec4(W, 1.);
    vec2 at = clamp(clip.xy / clip.w * .5 + .5, vec2(0.), vec2(1.));
    vec3 col = length(worldAt(at) - W) < s * .5 ? texture(scene, at).rgb : texture(scene, uv).rgb;
    // per stroke value / hue nudge, bristle streaks along the stroke
    float v = hash(seed + 5.5) - .5, h = hash(seed + 9.9) - .5;
    col *= 1. + jitter * (v * 2. + h * vec3(.8, .2, -.8));
    col *= 1. + jitter * .6 * (hash(vec3(floor(local.y * 9.), seed.xy)) - .5);
    return vec4(col, 1.);
}

void main() {
    float d = texture(depth, uv).r;
    gl_FragDepth = d;
    vec4 c0 = texture(scene, uv);
    if (d >= 1.) { color = vec4(grade(c0.rgb), c0.a); return; }
    vec3 P = worldAt(uv), X = worldAt(uv + vec2(texel.x, 0.)) - P, Y = worldAt(uv + vec2(0., texel.y)) - P;
    vec3 N = normalize(cross(X, Y));
    // world size: at least pixels on screen; between two powers of two cross faded
    float level = min(5., log2(max(size, length(X) * pixels) / size)), l0 = floor(level), f = fract(level);
    vec4 a = stroke(P, N, size * exp2(l0)), b = stroke(P, N, size * exp2(l0 + 1.));
    vec3 ca = a.w > 0. ? a.rgb : c0.rgb, cb = b.w > 0. ? b.rgb : c0.rgb;
    // amount: strokes over the plain scene (1 = full paint, less = details show through)
    color = vec4(grade(mix(c0.rgb, mix(ca, cb, smoothstep(.3, .7, f)), amount)), c0.a);
}`;

export const SHADERS = {
    strokes: { vertex: FULLSCREEN, fragment: STROKES },
    tensor: { vertex: FULLSCREEN, fragment: TENSOR },
    plain: { vertex: FULLSCREEN, fragment: PLAIN },
    aniso: { vertex: FULLSCREEN, fragment: ANISO },
};
