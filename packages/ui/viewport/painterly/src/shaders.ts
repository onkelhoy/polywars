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
uniform float shift, saturation;
vec3 grade(vec3 c) {
    float l = dot(c, vec3(.299, .587, .114));
    c = mix(vec3(l), c, saturation);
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

export const SHADERS = {
    tensor: { vertex: FULLSCREEN, fragment: TENSOR },
    plain: { vertex: FULLSCREEN, fragment: PLAIN },
    aniso: { vertex: FULLSCREEN, fragment: ANISO },
};
