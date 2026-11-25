import { backyard } from '@polywar/backyard';

// a block of houses round a yard, drawn top down
const $ = s => document.querySelector(s), ctx = $('#c').getContext('2d'), S = 20;
function draw() {
    const n = 32, m = 32, mask = new Uint8Array(n * m), edge = new Uint8Array(n * m), shape = $('#shape').value;
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
        const k = j * n + i, ring = i < 2 || j < 2 || i >= n - 2 || j >= m - 2;
        let house = !ring && (i < 10 || j < 10 || i >= n - 10 || j >= m - 10);
        if (shape === 'strip') house = !ring && (j < 12 || j >= m - 12);
        if (shape === 'L') house = !ring && (i < 10 || j < 10 || (i >= n - 10 && j < 20));
        if (ring) edge[k] = 3; else if (house) edge[k] = 2; else mask[k] = 1;
    }
    // a passage through the bottom row
    for (let j = m - 10; j < m - 2; j++) for (const i of [15, 16]) { edge[j * n + i] = 3; }
    const y = backyard({ x0: 0, z0: 0, cell: 1, n, m, mask, edge, wealth: +$('#wealth').value, seed: +$('#seed').value });
    for (let k = 0; k < n * m; k++) {
        ctx.fillStyle = edge[k] === 2 ? '#999' : edge[k] === 3 ? '#a08060' : y.grass[k] ? '#7a6' : '#cb9';
        ctx.fillRect((k % n) * S, ((k / n) | 0) * S, S, S);
    }
    ctx.strokeStyle = '#dcb98a'; ctx.lineWidth = S * 1.4; ctx.lineCap = 'round';
    for (const p of y.paths) { ctx.beginPath(); p.line.forEach(([x, z], i) => i ? ctx.lineTo(x * S, z * S) : ctx.moveTo(x * S, z * S)); ctx.stroke(); }
    ctx.font = '10px system-ui'; ctx.fillStyle = '#222';
    for (const p of y.props) { ctx.beginPath(); ctx.arc(p.x * S, p.z * S, 4, 0, 7); ctx.fill(); ctx.fillText(p.asset.split('/').pop(), p.x * S + 5, p.z * S - 4); }
}
document.querySelectorAll('input, select').forEach(e => e.oninput = draw);
draw();
