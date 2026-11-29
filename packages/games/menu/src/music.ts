import { AudioMixer } from "@papit/audio";

const KEY = "pw-menu-music";

/**
 * Menu music: plays the tracks shuffled, loops the list, crossfades between songs.
 * Volume + mute are saved (localStorage). Starts on the first click / key (browsers block autoplay).
 */
export class MenuMusic {
    readonly mixer: AudioMixer;
    private order: string[] = [];
    private index = -1;
    private timer: ReturnType<typeof setTimeout> | undefined;
    private playing = false;
    private saved: { volume: number; muted: boolean };

    constructor(readonly tracks: string[], options: { mixer?: AudioMixer; fade?: number } = {}) {
        this.mixer = options.mixer ?? new AudioMixer();
        this.fade = options.fade ?? 3;
        try { this.saved = { volume: .6, muted: false, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; }
        catch { this.saved = { volume: .6, muted: false }; }
        this.apply();
        const first = () => { removeEventListener("pointerdown", first); removeEventListener("keydown", first); this.start(); };
        addEventListener("pointerdown", first);
        addEventListener("keydown", first);
    }

    private fade: number;

    get volume() { return this.saved.volume; }
    set volume(value: number) { this.saved.volume = Math.max(0, Math.min(1, value)); this.save(); }
    get muted() { return this.saved.muted; }
    set muted(value: boolean) { this.saved.muted = value; this.save(); }

    private save() {
        localStorage.setItem(KEY, JSON.stringify(this.saved));
        this.apply();
    }

    private apply() {
        this.mixer.bus("music").fadeTo(this.saved.muted ? 0 : this.saved.volume, { seconds: .2 });
    }

    /** Start the list (call inside a user gesture, or let the first click do it). */
    start() {
        if (this.playing) return;
        this.playing = true;
        this.mixer.unlock();
        this.next();
    }

    private async next() {
        if (!this.playing) return;
        if (++this.index >= this.order.length)
        {
            this.order = [...this.tracks].sort(() => Math.random() - .5);
            this.index = 0;
        }
        const url = this.order[this.index];
        if (!this.mixer.has(url)) await this.mixer.load(url, url, { stream: true });
        if (!this.playing) return;
        this.mixer.music.play(url, { seconds: this.fade, loop: false });
        const seconds = await duration(url);
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.next(), Math.max(5, seconds - this.fade) * 1000);
    }

    /** Fade out (the game starts). */
    stop(seconds = 1.5) {
        this.playing = false;
        clearTimeout(this.timer);
        this.mixer.music.stop({ seconds });
    }
}

function duration(url: string) {
    return new Promise<number>(resolve => {
        const audio = new Audio();
        audio.preload = "metadata";
        audio.onloadedmetadata = () => resolve(audio.duration || 180);
        audio.onerror = () => resolve(180);
        audio.src = url;
    });
}
