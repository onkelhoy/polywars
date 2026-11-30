import type { Layer3D } from "@papit/game-engine";

const VERTEX = `#version 300 es
out vec2 vUv;
void main() {
    vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
    vUv = p * .5 + .5;
    gl_Position = vec4(p, 0.0, 1.0);
}`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D frame;
uniform float grey, expose, vignette, white, top, aspect, blur;
out vec4 outColor;
float luma(vec3 c) { return dot(c, vec3(.299, .587, .114)); }
void main() {
    vec3 c = texture(frame, vUv).rgb;
    // the scene's average light (smallest mips): a dark scene hardly over-exposes, bright things in it still bloom
    float avg = luma(textureLod(frame, vec2(.5), 10.0).rgb), day = smoothstep(.1, .35, avg);
    vec3 soft = textureLod(frame, vUv, 4.0).rgb;
    // groggy: the view goes soft (blood loss, waking), more in the dark
    c = mix(c, textureLod(frame, vUv, 2.5).rgb, min(1.0, blur * (1.4 - .6 * day)));
    vec3 bloom = max(soft - .55, 0.0) * 2.5;
    float lift = expose * (.08 + 1.8 * avg);
    c = c * (1.0 + lift) + bloom * expose * 1.5 + lift * .25 * (1.0 - c) * min(1.0, avg * 3.0);
    // blood loss: the colour drains
    c = mix(c, vec3(luma(c)), grey);
    // dark creeping in from the corners
    vec2 p = (vUv - .5) * vec2(aspect, 1.0);
    float v = 1.0 - smoothstep(.75 - vignette * .45, 1.0 - vignette * .2, length(p));
    c *= mix(1.0, v * v, vignette);
    // the arm over the eyes: a dark warm band from the top (the reflex)
    float arm = smoothstep(1.02 - top * .75, .92 - top * .75, 1.0 - vUv.y + sin(vUv.x * 3.0) * .03);
    c = mix(c, vec3(.09, .06, .05), arm * top);
    // death: to white by day, to a dim grey dark at night
    c = mix(c, mix(vec3(.05, .05, .06), vec3(1.0, .98, .95), day), white);
    outColor = vec4(c, 1.0);
}`;

/** what the body is going through (the host sets it each frame) */
export type ShockState = {
    /** 0..1 blood lost (bleeding: grey, brighter, dark corners) */
    blood?: number;
    /** dead: white-out */
    dead?: boolean;
    /** 0..1 the arm over the eyes (`@polywar/reflex`) */
    shield?: number;
};

/**
 * Shock vision (client, a post pass over the frame): losing blood drains the colour, over-exposes more and more and
 * darkens the corners; dying fades to white; waking from out cold (`wake()`) opens on a washed out image that settles
 * over ~8 s (fast first, slow at the end). Over-exposure scales with the scene's average light (night: little),
 * while bright things in view (lamps, fire, flares) bloom hard. `set(state)`, `update(dt)`, `draw()` last in the frame.
 */
export class ShockVision {
    private gl: WebGL2RenderingContext;
    private program?: WebGLProgram;
    private u: Record<string, WebGLUniformLocation | null> = {};
    private vao: WebGLVertexArrayObject;
    private tex?: { texture: WebGLTexture; w: number; h: number };
    private state: Required<ShockState> = { blood: 0, dead: false, shield: 0 };
    /** eased values now */
    grey = 0; expose = 0; vignette = 0; white = 0; blur = 0;
    /** s since waking (eye light adaptation), Infinity = settled */
    private woke = Infinity;
    /** how long the eyes take to settle, s */
    adapt = 8;

    constructor(layer: Layer3D) {
        const gl = this.gl = layer.gl;
        this.vao = gl.createVertexArray()!;
        layer.createProgram(`pw-shock-${Math.random().toString(36).slice(2)}`, VERTEX, FRAGMENT).then(p => {
            this.program = p;
            for (const n of ["frame", "grey", "expose", "vignette", "white", "top", "aspect", "blur"]) this.u[n] = gl.getUniformLocation(p, n);
        });
    }

    set(s: ShockState) { Object.assign(this.state, s); }
    /** the eyes open after being out cold: washed out, settling */
    wake() { this.woke = 0; }

    update(dt: number) {
        const s = this.state, b = Math.max(0, Math.min(1, s.blood));
        this.woke += dt;
        // waking: 1 -> 0, fast at first, slow at the end
        const w = this.woke < this.adapt ? Math.pow(1 - this.woke / this.adapt, 3) : 0;
        const ease = (v: number, to: number, rate: number) => v + (to - v) * Math.min(1, dt * rate);
        this.grey = ease(this.grey, s.dead ? 1 : Math.pow(b, 1.2) * .95, 1.5);
        this.expose = ease(this.expose, Math.max(Math.pow(b, 2.5) * 2.2, w * 3), w > 0 ? 20 : 1.5);
        this.vignette = ease(this.vignette, s.dead ? 0 : Math.min(1, b * 1.2), 1.5);
        this.blur = ease(this.blur, s.dead ? 1 : Math.max(Math.pow(b, 1.5) * .7, w), w > 0 ? 20 : 1.5);
        this.white = ease(this.white, s.dead ? 1 : 0, s.dead ? .6 : 3);
    }

    get active() { return this.grey > .01 || this.expose > .01 || this.vignette > .01 || this.white > .01 || this.blur > .01 || this.state.shield > .01; }

    draw() {
        const gl = this.gl;
        if (!this.program || !this.active) return;
        const vp = gl.getParameter(gl.VIEWPORT) as Int32Array;
        if (!this.tex || this.tex.w !== vp[2] || this.tex.h !== vp[3])
        {
            if (this.tex) gl.deleteTexture(this.tex.texture);
            const texture = gl.createTexture()!;
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.texStorage2D(gl.TEXTURE_2D, 1 + Math.floor(Math.log2(Math.max(vp[2], vp[3]))), gl.RGBA8, vp[2], vp[3]);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            this.tex = { texture, w: vp[2], h: vp[3] };
        }
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.tex.texture);
        gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, vp[0], vp[1], vp[2], vp[3]);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.useProgram(this.program);
        gl.uniform1i(this.u.frame, 0);
        gl.uniform1f(this.u.grey, this.grey);
        gl.uniform1f(this.u.expose, this.expose);
        gl.uniform1f(this.u.vignette, this.vignette);
        gl.uniform1f(this.u.white, this.white);
        gl.uniform1f(this.u.blur, this.blur);
        gl.uniform1f(this.u.top, this.state.shield);
        gl.uniform1f(this.u.aspect, vp[2] / Math.max(1, vp[3]));
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.BLEND);
        gl.bindVertexArray(this.vao);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindVertexArray(null);
        gl.enable(gl.DEPTH_TEST);
    }
}
