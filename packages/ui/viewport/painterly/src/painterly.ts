import type { Layer3D } from "@papit/game-engine";
import { SHADERS } from "./shaders";

/**
 * `mode` plain (4 square quadrants) or anisotropic (an ellipse along the local edges: strokes), `radius` pixels,
 * `hardness` / `sharpness` how strongly the calmest sector wins, `alpha` how stretched the strokes get (aniso),
 * colour: `shadowTint` / `lightTint` multiplied into darks / lights by `shift` 0..1, `saturation` (1 = as is),
 * `sky` filter the sky too (else it is only graded).
 */
export type PainterlyOptions = {
    mode: "plain" | "anisotropic";
    radius: number;
    hardness: number;
    sharpness: number;
    alpha: number;
    shadowTint: [number, number, number];
    lightTint: [number, number, number];
    shift: number;
    saturation: number;
    sky: boolean;
};

export const PAINTERLY_DEFAULTS: PainterlyOptions = {
    mode: "anisotropic", radius: 5, hardness: 8, sharpness: 8, alpha: 1,
    shadowTint: [.72, .82, 1.05], lightTint: [1.06, 1.02, .9], shift: .6, saturation: 1.1, sky: false,
};

type Program = { program: WebGLProgram; uniforms: Record<string, WebGLUniformLocation | null> };
type Target = { width: number; height: number; msaa: WebGLFramebuffer; color: WebGLRenderbuffer; depthBuffer: WebGLRenderbuffer;
    resolved: WebGLFramebuffer; scene: WebGLTexture; depth: WebGLTexture; tensorBuffer: WebGLFramebuffer | null; tensor: WebGLTexture | null };

const NAMES = ["scene", "depth", "tensor", "texel", "radius", "hardness", "sharpness", "alpha", "skipSky", "shadowTint", "lightTint", "shift", "saturation"];
let passes = 0;

/**
 * Painterly post pass round any WebGL2 drawing (like `@polywar/ssao`): `begin()` sends the frame offscreen,
 * `end()` draws it Kuwahara filtered and colour graded into the canvas with its depth, so what is drawn after
 * (grass, UI, effects) stays crisp and still depth tests. Anisotropic needs float targets (EXT_color_buffer_float),
 * else it falls back to plain.
 */
export class Painterly {
    options: PainterlyOptions;
    readonly gl: WebGL2RenderingContext;
    readonly ready: Promise<void>;
    private programs?: { tensor: Program; plain: Program; aniso: Program };
    private target?: Target;
    private vao: WebGLVertexArrayObject;
    private float: boolean;
    private active = false;

    constructor(readonly layer: Layer3D, options: Partial<PainterlyOptions> = {}) {
        this.gl = layer.gl;
        this.options = { ...PAINTERLY_DEFAULTS, ...options };
        this.vao = this.gl.createVertexArray()!;
        this.float = !!this.gl.getExtension("EXT_color_buffer_float");
        const id = `pw-painterly-${passes++}`;
        this.ready = Promise.all([this.compile(id + "-tensor", SHADERS.tensor), this.compile(id + "-plain", SHADERS.plain), this.compile(id + "-aniso", SHADERS.aniso)])
            .then(([tensor, plain, aniso]) => { this.programs = { tensor, plain, aniso }; });
    }

    /** Draw into the offscreen frame from here on. Clear it yourself (the renderer's `begin` does). */
    begin() {
        this.active = !!this.programs;
        if (!this.active) return;
        const gl = this.gl, t = this.resize(gl.drawingBufferWidth, gl.drawingBufferHeight);
        gl.bindFramebuffer(gl.FRAMEBUFFER, t.msaa);
        gl.viewport(0, 0, t.width, t.height);
    }

    /** the filtered frame into the canvas, depth written back */
    end() {
        if (!this.active || !this.programs || !this.target) return;
        this.active = false;
        const gl = this.gl, t = this.target, o = this.options;
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, t.msaa);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, t.resolved);
        gl.blitFramebuffer(0, 0, t.width, t.height, 0, 0, t.width, t.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
        gl.blitFramebuffer(0, 0, t.width, t.height, 0, 0, t.width, t.height, gl.DEPTH_BUFFER_BIT, gl.NEAREST);

        const blend = gl.isEnabled(gl.BLEND), test = gl.isEnabled(gl.DEPTH_TEST), func = gl.getParameter(gl.DEPTH_FUNC), mask = gl.getParameter(gl.DEPTH_WRITEMASK);
        gl.disable(gl.BLEND);
        gl.bindVertexArray(this.vao);
        const aniso = o.mode === "anisotropic" && !!t.tensor;
        if (aniso)
        {
            gl.bindFramebuffer(gl.FRAMEBUFFER, t.tensorBuffer);
            gl.viewport(0, 0, t.width, t.height);
            gl.disable(gl.DEPTH_TEST);
            const p = this.programs.tensor;
            gl.useProgram(p.program);
            this.bind(0, t.scene, p.uniforms.scene);
            gl.uniform2f(p.uniforms.texel, 1 / t.width, 1 / t.height);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, t.width, t.height);
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.ALWAYS);
        gl.depthMask(true);
        const p = aniso ? this.programs.aniso : this.programs.plain, u = p.uniforms;
        gl.useProgram(p.program);
        this.bind(0, t.scene, u.scene);
        this.bind(1, t.depth, u.depth);
        if (aniso) this.bind(2, t.tensor!, u.tensor);
        gl.uniform2f(u.texel, 1 / t.width, 1 / t.height);
        gl.uniform1f(u.radius, Math.max(1, Math.min(aniso ? 12 : 12, o.radius)));
        gl.uniform1f(u.hardness, o.hardness);
        gl.uniform1f(u.sharpness, o.sharpness);
        gl.uniform1f(u.alpha, o.alpha);
        gl.uniform1i(u.skipSky, o.sky ? 0 : 1);
        gl.uniform3fv(u.shadowTint, o.shadowTint);
        gl.uniform3fv(u.lightTint, o.lightTint);
        gl.uniform1f(u.shift, o.shift);
        gl.uniform1f(u.saturation, o.saturation);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        for (const unit of [2, 1, 0]) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, null); }
        gl.bindVertexArray(null);
        gl.useProgram(null);
        gl.depthFunc(func);
        gl.depthMask(mask);
        if (!test) gl.disable(gl.DEPTH_TEST);
        if (blend) gl.enable(gl.BLEND);
    }

    destroy() {
        this.free();
        this.gl.deleteVertexArray(this.vao);
        if (this.programs) for (const p of Object.values(this.programs)) this.gl.deleteProgram(p.program);
        this.programs = undefined;
    }

    private bind(unit: number, texture: WebGLTexture, at: WebGLUniformLocation | null) {
        const gl = this.gl;
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.uniform1i(at, unit);
    }

    private resize(width: number, height: number): Target {
        const gl = this.gl, t = this.target;
        if (t && t.width === width && t.height === height) return t;
        this.free();
        const samples = gl.getContextAttributes()?.antialias ? Math.min(4, gl.getParameter(gl.MAX_SAMPLES)) : 0;
        const storage = (format: number) => {
            const r = gl.createRenderbuffer()!;
            gl.bindRenderbuffer(gl.RENDERBUFFER, r);
            gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, width, height);
            return r;
        };
        const texture = (format: number, base: number, type: number, filter: number) => {
            const x = gl.createTexture()!;
            gl.bindTexture(gl.TEXTURE_2D, x);
            gl.texImage2D(gl.TEXTURE_2D, 0, format, width, height, 0, base, type, null);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            return x;
        };
        const color = storage(gl.RGBA8), depthBuffer = storage(gl.DEPTH_COMPONENT24);
        const msaa = gl.createFramebuffer()!;
        gl.bindFramebuffer(gl.FRAMEBUFFER, msaa);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthBuffer);
        const scene = texture(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.NEAREST);
        const depth = texture(gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, gl.NEAREST);
        const resolved = gl.createFramebuffer()!;
        gl.bindFramebuffer(gl.FRAMEBUFFER, resolved);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, scene, 0);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
        let tensor: WebGLTexture | null = null, tensorBuffer: WebGLFramebuffer | null = null;
        if (this.float)
        {
            tensor = texture(gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR);
            tensorBuffer = gl.createFramebuffer()!;
            gl.bindFramebuffer(gl.FRAMEBUFFER, tensorBuffer);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tensor, 0);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.bindRenderbuffer(gl.RENDERBUFFER, null);
        gl.bindTexture(gl.TEXTURE_2D, null);
        return this.target = { width, height, msaa, color, depthBuffer, resolved, scene, depth, tensorBuffer, tensor };
    }

    private free() {
        const gl = this.gl, t = this.target;
        if (!t) return;
        for (const f of [t.msaa, t.resolved, t.tensorBuffer]) if (f) gl.deleteFramebuffer(f);
        for (const r of [t.color, t.depthBuffer]) gl.deleteRenderbuffer(r);
        for (const x of [t.scene, t.depth, t.tensor]) if (x) gl.deleteTexture(x);
        this.target = undefined;
    }

    private async compile(name: string, source: { vertex: string; fragment: string }): Promise<Program> {
        const program = await this.layer.createProgram(name, source.vertex, source.fragment);
        const uniforms: Program["uniforms"] = {};
        for (const n of NAMES) uniforms[n] = this.gl.getUniformLocation(program, n);
        return { program, uniforms };
    }
}
