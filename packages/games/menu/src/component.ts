// system
import { bind, CustomElement, html, property } from "@papit/web-component";
import "@papit/button";
import type { Game, Net } from "@polywar/net";

// local
import sheet from "./style.css" with { type: "css" };
import { FIELDS, SETUP, WORLD_FIELDS, type Setup } from "./setup";

export type Screen = "start" | "mode" | "net" | "setup" | "online" | "room";
export type Mode = "explore" | "hunt" | "warfare";
export type PlayDetail = { mode: Mode; online: boolean; settings: Setup; game?: Game };

/** label + kind per setup field: options for selects, [min, max, step] for ranges, "check" / "seed" */
const UI: Record<keyof Setup, [string, string[] | [number, number, number] | "check" | "seed"]> = {
    size: ["World size", ["small", "medium", "large"]],
    preset: ["Land", ["grassland", "mountains", "desert", "islands", "forest"]],
    roads: ["Roads", "check"],
    towns: ["Towns", ["none", "few", "many"]],
    rail: ["Rail", "check"],
    animals: ["Animals", "check"],
    seed: ["Seed", "seed"],
    bots: ["Bots", [0, 64, 1]],
    skill: ["Bot skill", [0, 1, .05]],
    vehicles: ["Vehicles", "check"],
    planes: ["Planes", "check"],
    amount: ["Animal amount", ["few", "normal", "many"]],
    predators: ["Predators", "check"],
    hour: ["Time of day (-1 = now)", [-1, 23, 1]],
};

const MODES: { id: Mode; name: string; text: string }[] = [
    { id: "explore", name: "Explore", text: "Walk, drive and fly the land. Offline." },
    { id: "hunt", name: "Hunt", text: "Track animals in the wild. Offline." },
    { id: "warfare", name: "Warfare", text: "Fight for the land, offline with bots or online." },
];

/**
 * The game menu: start -> mode -> (warfare) offline / online -> setup / online list -> room -> play.
 * Paper look lives in `style.css` only.
 *
 * @element pw-menu
 * @property {Net} net network for the online screens (property only)
 * @fires play `CustomEvent<PlayDetail>` the player pressed play
 * @fires camp the player picked the training camp
 * @fires screen `CustomEvent<Screen>` the screen changed (background camera)
 */
export class Menu extends CustomElement {
    static sheet = sheet;

    @property({ attribute: false }) net: Net | null = null;
    /** volume + mute shown on the start screen (a `MenuMusic`) */
    @property({ attribute: false, rerender: true }) music: { volume: number; muted: boolean } | null = null;
    @property({ type: String, rerender: true, after: function (this: Menu) { this.changed(); } }) screen: Screen = "start";

    mode: Mode = "warfare";
    /** the setup screen's values (saved per browser) */
    setup: Setup = load();
    online = false;
    game: Game | null = null;
    private trail: Screen[] = [];

    connectedCallback() {
        super.connectedCallback?.();
        window.addEventListener("keydown", this.handleKey);
    }

    disconnectedCallback() {
        super.disconnectedCallback?.();
        window.removeEventListener("keydown", this.handleKey);
    }

    /** Go to a screen (remembered for back). */
    go(screen: Screen) {
        if (screen === this.screen) return;
        this.trail.push(this.screen);
        this.screen = screen;
    }

    back() {
        const last = this.trail.pop();
        if (!last) return;
        if (this.screen === "room") this.game?.leave?.();
        this.screen = last;
    }

    /** Settings the setup screen gives. */
    settings(): Setup {
        return { ...this.setup };
    }

    update(): undefined {
        const result = super.update();
        const lobby = this.shadowRoot?.querySelector<HTMLElement & { net: Net | null }>("pw-lobby");
        if (lobby && lobby.net !== this.net) lobby.net = this.net;
        const room = this.shadowRoot?.querySelector<HTMLElement & { game: Game | null }>("pw-room");
        if (room && room.game !== this.game) room.game = this.game;
        return result;
    }

    private changed() {
        this.dispatchEvent(new CustomEvent("screen", { detail: this.screen, bubbles: true, composed: true }));
    }

    private play() {
        const detail: PlayDetail = { mode: this.mode, online: this.online, settings: this.settings(), game: this.game ?? undefined };
        this.dispatchEvent(new CustomEvent("play", { detail, bubbles: true, composed: true }));
    }

    // ------------------------------------------------------------------ handlers

    @bind
    private handleKey(event: KeyboardEvent) {
        if ((event.target as HTMLElement)?.closest?.("input, select, textarea")) return;
        if (event.key === "Escape") this.back();
        if (event.key === "Enter")
        {
            const main = this.shadowRoot?.querySelector<HTMLElement>("[data-main]");
            main?.click();
        }
    }

    @bind
    private handleSetup(event: Event) {
        const input = event.target as HTMLInputElement;
        const key = input.name as keyof Setup;
        if (!(key in SETUP)) return;
        const base = SETUP[key];
        (this.setup as any)[key] = typeof base === "boolean" ? input.checked : typeof base === "number" ? Number(input.value) : input.value;
        save(this.setup);
        this.requestUpdate();
    }

    @bind
    private handleSeed() {
        this.setup.seed = Math.floor(Math.random() * 1e6);
        save(this.setup);
        this.requestUpdate();
    }

    @bind
    private handleMute() {
        if (!this.music) return;
        this.music.muted = !this.music.muted;
        this.requestUpdate();
    }

    @bind
    private handleVolume(event: Event) {
        if (!this.music) return;
        this.music.volume = Number((event.target as HTMLInputElement).value);
        if (this.music.muted) { this.music.muted = false; this.requestUpdate(); }
    }

    @bind
    private handleMode(event: Event) {
        const id = (event.target as HTMLElement).closest<HTMLElement>("[data-mode]")?.dataset.mode as Mode | undefined;
        if (!id) return;
        this.mode = id;
        this.online = false;
        this.go(id === "warfare" ? "net" : "setup");
    }

    @bind
    private handleGame(event: CustomEvent<Game>) {
        this.game = event.detail;
        this.go("room");
    }

    // ------------------------------------------------------------------ render

    private renderStart() {
        return html`
            <h1>Polywar</h1>
            <nav>
                <pap-button data-main @click="${() => this.go("mode")}">Play</pap-button>
                <pap-button variant="outline" @click="${() => this.dispatchEvent(new CustomEvent("camp", { bubbles: true, composed: true }))}">Training camp</pap-button>
            </nav>
            ${this.music ? html`
                <label class="music">
                    <button class="mute" @click="${this.handleMute}" aria-label="mute">${this.music.muted ? "♪ off" : "♪ on"}</button>
                    <input type="range" min="0" max="1" step="0.05" value="${String(this.music.volume)}" @input="${this.handleVolume}" aria-label="music volume" />
                </label>` : ""}
            <slot name="start"></slot>
        `;
    }

    private renderMode() {
        return html`
            <h2>Mode</h2>
            <ul class="modes" @click="${this.handleMode}">
                ${MODES.map((mode, i) => html`<li><button data-mode="${mode.id}" ${i === 0 && "data-main"}><b>${mode.name}</b><span>${mode.text}</span></button></li>`)}
            </ul>
        `;
    }

    private renderNet() {
        return html`
            <h2>Warfare</h2>
            <nav>
                <pap-button data-main @click="${() => { this.online = false; this.go("setup"); }}">Offline (bots)</pap-button>
                <pap-button variant="outline" @click="${() => { this.online = true; this.go("online"); }}">Online</pap-button>
            </nav>
        `;
    }

    private renderSetup() {
        return html`
            <h2>Setup · ${this.mode}${this.online ? " · host" : ""}</h2>
            <form class="setup" @change="${this.handleSetup}" @submit="${(e: Event) => e.preventDefault()}">
                <fieldset><legend>World</legend>${WORLD_FIELDS.map(key => this.renderField(key))}</fieldset>
                <fieldset><legend>${this.mode}</legend>${FIELDS[this.mode].map(key => this.renderField(key))}</fieldset>
                <slot name="setup"></slot>
            </form>
            <nav><pap-button data-main @click="${() => this.play()}">${this.online ? "Host" : "Play"}</pap-button></nav>
        `;
    }

    private renderField(key: keyof Setup) {
        const [label, kind] = UI[key], value = this.setup[key];
        if (kind === "check") return html`<label class="check"><input type="checkbox" name="${key}" ${value && "checked"} /> ${label}</label>`;
        if (kind === "seed") return html`<label>${label} <span class="seed"><input type="number" name="seed" value="${String(value)}" /><button type="button" @click="${this.handleSeed}">🎲</button></span></label>`;
        if (typeof kind[0] === "number")
        {
            const [min, max, step] = kind as number[];
            return html`<label>${label} <span class="range"><input type="range" name="${key}" min="${min}" max="${max}" step="${step}" value="${String(value)}" /><output>${String(value)}</output></span></label>`;
        }
        return html`<label>${label} <select name="${key}">${(kind as string[]).map(o => html`<option value="${o}" ${o === value && "selected"}>${o}</option>`)}</select></label>`;
    }

    private renderOnline() {
        return html`
            <h2>Online games</h2>
            <nav><pap-button data-main @click="${() => this.go("setup")}">Create game</pap-button></nav>
            <pw-lobby @game="${this.handleGame}"></pw-lobby>
        `;
    }

    private renderRoom() {
        return html`
            <h2>Room</h2>
            <pw-room @start="${() => this.play()}" @leave="${() => this.back()}"></pw-room>
        `;
    }

    render() {
        const screen = this.screen;
        const body =
            screen === "mode" ? this.renderMode() :
            screen === "net" ? this.renderNet() :
            screen === "setup" ? this.renderSetup() :
            screen === "online" ? this.renderOnline() :
            screen === "room" ? this.renderRoom() :
            this.renderStart();
        return html`
            <section class="sheet" data-screen="${screen}">
                ${screen === "start" ? "" : html`<button class="back" @click="${this.back}" aria-label="back">← Back</button>`}
                ${body}
            </section>
        `;
    }
}

const KEY = "pw-menu-setup";
function load(): Setup {
    try { return { ...SETUP, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; }
    catch { return { ...SETUP }; }
}
function save(setup: Setup) {
    localStorage.setItem(KEY, JSON.stringify(setup));
}

declare global {
    interface HTMLElementTagNameMap {
        "pw-menu": Menu;
    }
}
