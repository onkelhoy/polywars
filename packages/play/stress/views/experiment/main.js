import { Stress } from '@polywar/stress';

const log = [];
const s = new Stress({ onpanic: on => log.unshift(on ? "PANIC" : "calm") });
document.querySelectorAll("button").forEach(b => b.onclick = () => s.push(JSON.parse(b.dataset.e)));
let last = performance.now();
const tick = t => {
    const dt = (t - last) / 1000; last = t;
    if (document.getElementById("close").checked) s.push({ kind: "close", distance: 3 }, dt);
    s.update(dt);
    document.getElementById("fill").style.width = s.value * 100 + "%";
    document.body.classList.toggle("panic", s.panic);
    document.getElementById("txt").textContent = `value ${s.value.toFixed(2)}  ${s.panic ? "PANIC" : ""}  | ${log.slice(0, 5).join(", ")}`;
    requestAnimationFrame(tick);
};
requestAnimationFrame(tick);
