import { Menu } from "./component.js";
import { Lobby } from "./lobby/component.js";
import { Room } from "./room/component.js";
import { Share } from "./share/component.js";

export * from "./component.js";
export * from "./lobby/component.js";
export * from "./room/component.js";
export * from "./share/component.js";
export * from "./share/code.js";
export * from "./share/qr.js";
export { hasCamera, type CameraError } from "./share/scanner.js";

const define = (tag: string, type: CustomElementConstructor) => { if (!customElements.get(tag)) customElements.define(tag, type); };
define("pw-share", Share);
define("pw-lobby", Lobby);
define("pw-room", Room);
define("pw-menu", Menu);
export * from "./music.js";
export * from "./setup.js";
