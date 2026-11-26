// system
import { CustomElement, html, property } from "@papit/web-component";
import { Camera, GameEngine, GameObject, type Layer3D } from "@papit/game-engine";

// local
import sheet from "./style.css" with { type: "css" };
import "@papit/joystick";
import { fly, panZoom, walk } from "@polywar/viewport-camera";
import { SSAO } from "@polywar/ssao";
import { Painterly } from "@polywar/painterly";
import type { PanMode, TouchInput, WalkSetting } from "@polywar/viewport-camera";
import type { Color, ViewportMode } from "./types";

/**
 * Stage for 3D views: a WebGL2 canvas on `@papit/game-engine`, a camera you can switch between
 * `pan` (map style pan / turn / zoom) and `fly` (free flight), keeping where it is, or `walk` (first person on `walking.ground`;
 * Esc goes back to the mode before and fires `walkexit`).
 * Children are an overlay panel: pointer, wheel and typing in it never move the camera.
 * Set `draw` (and `tick`) to draw each frame; `background` follows the page theme.
 */
export class Viewport extends CustomElement {
    static sheet = sheet;

    @property({ rerender: true, after: function (this: Viewport) { this.applyMode(); } }) mode: ViewportMode = "pan";
    /** pan mode drag: `screen` moves in the view plane (full 3D), `ground` slides over the ground (in-game style) */
    @property({ after: function (this: Viewport) { this.applyMode(); } }) pan: PanMode = "screen";
    /** pan mode: farthest zoom from the pivot */
    @property({ type: Number, attribute: "max-distance", after: function (this: Viewport) { this.applyMode(); } }) maxDistance: number = 2000;
    /** fly speed, units per second (the wheel changes it while flying) */
    @property({ type: Number }) speed: number = 5;
    @property({ type: Number }) near: number = .05;
    @property({ type: Number }) far: number = 1000;
    /** render at most this many pixels per CSS pixel (phones are 3x: 9x the pixels to shade); 0 = the device's */
    @property({ type: Number, attribute: "max-pixel-ratio", after: function (this: Viewport) { this.applyScale(); } }) maxPixelRatio: number = 0;
    /** on screen controls (`@papit/joystick`) in walk / fly: `auto` on touch screens, `on`, `off` */
    @property({ rerender: true }) touch: "auto" | "on" | "off" = "auto";
    /** hide the mode bar */
    @property({ type: Boolean, attribute: "no-bar" }) noBar: boolean = false;
    /** hide the direction arrows (bottom-left); the bar's "axes" button toggles them too */
    @property({ type: Boolean, attribute: "no-axes", rerender: true }) noAxes: boolean = false;

    /** hide the origin dot; the bar's "origin" button toggles it */
    @property({ type: Boolean, attribute: "no-origin", rerender: true }) noOrigin: boolean = false;
    /** screen space ambient occlusion round `draw` (`@polywar/ssao`); its look in `occlusion.options` */
    @property({ type: Boolean }) ssao: boolean = false;
    /** the SSAO pass (made on first use) */
    get occlusion() { return this.ao ??= this.layer ? new SSAO(this.layer) : undefined; }
    private ao?: SSAO;
    /** painterly brush strokes round `draw` (`@polywar/painterly`), inside SSAO; its look in `painterly.options` */
    @property({ type: Boolean }) paint: boolean = false;
    /** the painterly pass (made on first use) */
    get painterly() { return this.painter ??= this.layer ? new Painterly(this.layer) : undefined; }
    private painter?: Painterly;

    /** where the origin dot sits, world space */
    origin: [number, number, number] = [0, 0, 0];

    /** what `walk` mode stands on (set it before switching to `walk`) */
    walking?: Omit<WalkSetting, "exit">;
    /** the mode `walk` returns to */
    private walkFrom: ViewportMode = "pan";
    /** what the controllers read each frame: the overlay's stick and buttons (looked up live, they come and go with the mode) */
    private touchInput: TouchInput = (() => {
        const root = () => this.shadowRoot;
        const buttons = new Proxy({} as Record<string, { pressed: boolean } | undefined>, {
            get: (_, name) => root()?.querySelector<HTMLElement & { pressed: boolean }>(`.touch [name="${String(name)}"]`) ?? undefined,
        });
        return {
            get stick() { return root()?.querySelector<HTMLElement & { x: number; y: number }>(".touch pap-joystick") ?? undefined; },
            buttons,
        };
    })();

    /** on screen controls showing now */
    get touching() {
        const on = this.touch === "on" || (this.touch === "auto" && matchMedia("(pointer: coarse)").matches);
        return on && (this.mode === "walk" || this.mode === "fly");
    }

    /** called every frame before drawing, `dt` in seconds */
    tick?: (dt: number, demo: Viewport) => void;
    /** draw the scene; clear with `demo.background` */
    draw?: (camera: Camera, demo: Viewport) => void;

    engine?: GameEngine<any>;
    /** seconds since start */
    time = 0;
    /** page background as rgba 0..1, follows the light / dark theme */
    background: Color = [0, 0, 0, 1];
    private start: { position: number[]; rotation: number[]; target?: [number, number, number] } = { position: [6, 5, 8], rotation: [-.45, .65, 0] };
    /** pan mode's pivot */
    private pivot?: { x: number; y: number; z: number } & ArrayLike<number>;
    private resolveReady!: () => void;
    /** resolves once the engine and its layer exist */
    readonly ready = new Promise<void>(r => this.resolveReady = r);

    get layer() { return this.engine?.layers.main as Layer3D | undefined; }
    get gl() { return this.layer!.gl; }
    /** the walk controller while walking (`mover.push` for knockback, `feet`) */
    walker?: ReturnType<typeof walk>;

    get camera() { return this.layer?.camera ?? null; }

    firstRender() {
        super.firstRender();
        const engine = new GameEngine({ name: "main", query: "canvas", type: "webgl2", documentElement: this.shadowRoot!, theme: true });
        this.engine = engine;
        const demo = this;
        engine.add(new class extends GameObject {
            override update(dt: number) { demo.time += dt; demo.tick?.(dt, demo); demo.updateAxes(); demo.updateOrigin(); }
            override render(layer: any) { if (layer.camera) demo.frame(layer.camera); }
        }());
        engine.on("theme", () => this.readBackground());
        this.readBackground();
        this.applyMode();
        new ResizeObserver(() => this.applyScale()).observe(this.layer!.element);
        this.applyScale();
        engine.start();
        this.resolveReady();
    }

    /** canvas size from the CSS size and `max-pixel-ratio` (papit's layer has no render scale: its fixed size setting is used) */
    private applyScale() {
        const layer = this.layer;
        if (!layer) return;
        const el = layer.element, cap = this.maxPixelRatio, ratio = cap > 0 ? Math.min(devicePixelRatio, cap) : 0;
        layer.setting.width = ratio ? Math.max(1, Math.round(el.clientWidth * ratio)) : 0;
        layer.setting.height = ratio ? Math.max(1, Math.round(el.clientHeight * ratio)) : 0;
        layer.resize();
    }

    /** `draw`, offscreen: painted when `paint` is on, darkened by SSAO when `ssao` is on */
    private frame(camera: Camera) {
        const ao = this.ssao ? this.occlusion : undefined;
        this.drawing = camera;
        ao?.begin();
        this.painting = this.paint ? this.painterly : undefined;
        this.painting?.begin();
        this.draw?.(camera, this);
        this.endOcclusion();
        this.drawing = undefined;
    }

    /** Finish the paint and SSAO now (inside `draw`): what's drawn after goes straight to the canvas, e.g. first person hands. */
    endOcclusion() {
        if (!this.drawing) return;
        this.painting?.end(this.drawing);
        this.painting = undefined;
        this.ao?.end(this.drawing);
    }
    private painting?: Painterly;
    private drawing?: Camera;

    disconnectedCallback() {
        super.disconnectedCallback?.();
        this.engine?.stop();
    }

    /** Place the camera at `from` looking at `to` (keeps the current mode); pan turns around `to`. */
    look(from: [number, number, number], to: [number, number, number]) {
        const d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
        const flat = Math.hypot(d[0], d[2]);
        this.start = { position: [...from], rotation: [Math.atan2(d[1], flat), Math.atan2(-d[0], -d[2]), 0], target: [...to] };
        this.applyMode(true);
    }

    /** New camera with the current pose (or the start pose) and the mode's controller. */
    private applyMode(reset = false) {
        const layer = this.layer;
        if (!layer) return;
        const old = layer.camera;
        const pose = !reset && old ? { position: Array.from(old.position), rotation: Array.from(old.rotation) } : this.start;
        const kept = this.pivot ? Array.from(this.pivot) as [number, number, number] : undefined;
        const target = reset || !old ? this.start.target : kept;
        if (this.mode === "walk" && !this.walking) { this.mode = "pan"; return; }
        if (this.mode !== "walk") this.walkFrom = this.mode;
        const controller = this.mode === "walk" ? walk({ ...this.walking!, touch: this.touchInput, exit: this.exitWalk })
            : this.mode === "fly" ? fly({ speed: this.speed, touch: this.touchInput }) : panZoom({ pivot: target, pan: this.pan, max: this.maxDistance });
        this.pivot = "pivot" in controller ? controller.pivot : undefined;
        this.walker = "mover" in controller ? controller : undefined;
        const camera = new Camera({ near: this.near, far: this.far, controllers: [controller] });
        camera.position.set(pose.position);
        camera.rotation.set(pose.rotation);
        layer.camera = camera;
    }

    /** the host's resolved background (`--background` of the theme) as rgba, via a 1px canvas so any css colour works */
    private readBackground() {
        const computed = getComputedStyle(this).backgroundColor;
        const css = computed && computed !== "rgba(0, 0, 0, 0)" ? computed : this.engine?.theme === "dark" ? "#1c1c1e" : "#f2f2f2";
        const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
        ctx.fillStyle = css;
        ctx.fillRect(0, 0, 1, 1);
        const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
        this.background = [r / 255, g / 255, b / 255, 1];
    }

    /** turn the corner arrows with the camera: world axes projected on the camera's right / up */
    private updateAxes() {
        const svg = this.noAxes ? null : this.shadowRoot?.querySelector(".axes");
        const camera = this.camera;
        if (!svg || !camera) return;
        const pitch = camera.rotation[0], yaw = camera.rotation[1];
        const r = [Math.cos(yaw), 0, -Math.sin(yaw)];
        const f = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
        const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
        // far ends first so the near arrows draw on top
        const order = [0, 1, 2].sort((a, b) => f[b] - f[a]);
        order.forEach(k => {
            const g = svg.querySelector(`[data-axis="${k}"]`) as SVGGElement | null;
            if (!g) return;
            const x = r[k] * 22, y = -u[k] * 22;
            g.querySelector("line")!.setAttribute("x2", String(x));
            g.querySelector("line")!.setAttribute("y2", String(y));
            g.querySelector("circle")!.setAttribute("cx", String(x));
            g.querySelector("circle")!.setAttribute("cy", String(y));
            g.querySelector("text")!.setAttribute("x", String(x));
            g.querySelector("text")!.setAttribute("y", String(y));
            g.style.opacity = f[k] > .5 ? ".45" : "1";
            svg.appendChild(g);
        });
    }

    /** camera right, up, forward (world) */
    private basis() {
        const camera = this.camera!;
        const pitch = camera.rotation[0], yaw = camera.rotation[1];
        return {
            r: [Math.cos(yaw), 0, -Math.sin(yaw)],
            u: [Math.sin(yaw) * Math.sin(pitch), Math.cos(pitch), Math.cos(yaw) * Math.sin(pitch)],
            f: [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)],
        };
    }

    /** where a world point lands: [x, y] css px from the stage's top left + depth, null behind the camera */
    project(point: ArrayLike<number>): [number, number, number] | null {
        const camera = this.camera, stage = this.shadowRoot?.querySelector<HTMLElement>(".stage");
        if (!camera || !stage) return null;
        const { r, u, f } = this.basis(), p = camera.position;
        const d = [point[0] - p[0], point[1] - p[1], point[2] - p[2]];
        const dot3 = (a: number[]) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2];
        const z = dot3(f);
        if (z <= camera.near) return null;
        const w = stage.clientWidth, h = stage.clientHeight, t = Math.tan(camera.fov / 2) / (camera.zoom || 1);
        return [w / 2 + dot3(r) / (z * t) * h / 2, h / 2 - dot3(u) / (z * t) * h / 2, z];
    }

    /** world ray through a client point (e.g. a pointer event's clientX / clientY); `forward` is the camera's */
    ray(clientX: number, clientY: number) {
        const camera = this.camera, stage = this.shadowRoot?.querySelector<HTMLElement>(".stage");
        if (!camera || !stage) return null;
        const box = stage.getBoundingClientRect(), { r, u, f } = this.basis();
        const t = Math.tan(camera.fov / 2) / (camera.zoom || 1), h = box.height / 2;
        const x = (clientX - box.left - box.width / 2) / h * t, y = -(clientY - box.top - h) / h * t;
        const dir = [0, 1, 2].map(i => f[i] + r[i] * x + u[i] * y), l = Math.hypot(dir[0], dir[1], dir[2]);
        return { origin: [camera.position[0], camera.position[1], camera.position[2]], direction: dir.map(v => v / l), forward: f };
    }

    /** css px from a client point to the stage's top left */
    local(clientX: number, clientY: number): [number, number] {
        const box = this.shadowRoot?.querySelector<HTMLElement>(".stage")?.getBoundingClientRect();
        return box ? [clientX - box.left, clientY - box.top] : [clientX, clientY];
    }

    /** put the origin dot where `origin` lands on screen, hidden behind the camera */
    private updateOrigin() {
        const dot = this.noOrigin ? null : this.shadowRoot?.querySelector<HTMLElement>(".origin");
        if (!dot) return;
        const s = this.project(this.origin);
        if (!s) { dot.style.display = "none"; return; }
        dot.style.display = "";
        dot.style.transform = `translate(${s[0]}px, ${s[1]}px)`;
    }

    private exitWalk = () => { if (this.mode !== "walk") return; this.mode = this.walkFrom; this.dispatchEvent(new Event("walkexit")); };
    private handleexit = () => { if (this.mode === "walk") this.exitWalk(); else this.mode = "pan"; };
    private handleorigin = () => { this.noOrigin = !this.noOrigin; };
    private handleaxes = () => { this.noAxes = !this.noAxes; };
    private handlemode = (mode: ViewportMode) => () => { this.mode = mode; };

    render() {
        return html`
            <div class="stage" part="stage"><canvas part="canvas"></canvas></div>
            ${this.noOrigin ? "" : html`<div class="origin" part="origin"></div>`}
            <div class="panel" part="panel"><slot></slot></div>
            ${this.touching ? html`
                <div class="touch" part="touch">
                    <pap-joystick class="move"></pap-joystick>
                    <div class="buttons">
                        ${this.mode === "walk" ? html`
                            <pap-joystick-button name="jump">jump</pap-joystick-button>
                            <pap-joystick-button name="run">run</pap-joystick-button>
                        ` : html`
                            <pap-joystick-button name="up">up</pap-joystick-button>
                            <pap-joystick-button name="down">down</pap-joystick-button>
                            <pap-joystick-button name="fast">fast</pap-joystick-button>
                        `}
                    </div>
                    <button class="exit" @click="${this.handleexit}" aria-label="back">✕</button>
                </div>
            ` : ""}
            ${this.noAxes || this.touching ? "" : html`
                <svg class="axes" part="axes" viewBox="-32 -32 64 64">
                    <circle class="ring" r="30"></circle>
                    <g data-axis="0" class="x"><line x1="0" y1="0"></line><circle r="6"></circle><text>X</text></g>
                    <g data-axis="1" class="y"><line x1="0" y1="0"></line><circle r="6"></circle><text>Y</text></g>
                    <g data-axis="2" class="z"><line x1="0" y1="0"></line><circle r="6"></circle><text>Z</text></g>
                </svg>
            `}
            ${this.noBar ? "" : html`
                <div class="bar" part="bar">
                    <button class="${this.mode === "pan" ? "on" : ""}" @click="${this.handlemode("pan")}">pan</button>
                    <button class="${this.mode === "fly" ? "on" : ""}" @click="${this.handlemode("fly")}">fly</button>
                    <button class="${this.noAxes ? "" : "on"}" @click="${this.handleaxes}">axes</button>
                    <button class="${this.noOrigin ? "" : "on"}" @click="${this.handleorigin}">origin</button>
                    <span>${this.touching ? (this.mode === "walk" ? "stick walk · drag look" : "stick fly · drag look") : this.mode === "walk" ? "click to look · WASD walk · shift run · space jump · esc back"
                        : this.mode === "fly"
                        ? "click to look (esc frees) · right drag look · WASD · E/Q up/down · shift fast · wheel speed"
                        : this.touch !== "off" && matchMedia("(pointer: coarse)").matches ? "drag turn · two fingers pan · pinch zoom"
                        : "drag turn · right/shift drag pan · wheel zoom"}</span>
                </div>
            `}
        `;
    }
}

declare global {
    interface HTMLElementTagNameMap {
        "pw-viewport": Viewport;
    }
}
