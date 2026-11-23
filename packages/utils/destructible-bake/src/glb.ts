/** a mesh primitive of a node, model space (node world matrix applied), with its material's name */
export type GlbPart = { node: string; material?: string; positions: Float32Array; normals: Float32Array; colors?: Float32Array; uvs?: Float32Array; indices?: Uint32Array };

type Json = {
    nodes: { name?: string; mesh?: number; skin?: number; children?: number[]; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }[];
    meshes: { primitives: { attributes: Record<string, number>; indices?: number; material?: number; mode?: number }[] }[];
    accessors: { bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string; normalized?: boolean }[];
    bufferViews: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }[];
    materials?: { name?: string; pbrMetallicRoughness?: { baseColorFactor?: number[] } }[];
    scenes?: { nodes: number[] }[]; scene?: number;
};

const SIZE: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

/** every unskinned mesh node's triangles in model space (glTF: y up), with material names */
export function readGlb(data: Uint8Array): GlbPart[] {
    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let json!: Json, bin!: Uint8Array;
    for (let o = 12; o < data.byteLength;)
    {
        const len = dv.getUint32(o, true), type = dv.getUint32(o + 4, true), body = data.subarray(o + 8, o + 8 + len);
        if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(body));
        else if (type === 0x004e4942) bin = body;
        o += 8 + len;
    }
    const read = (i: number): Float32Array | Uint32Array => {
        const a = json.accessors[i], v = json.bufferViews[a.bufferView!], n = SIZE[a.type], start = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
        const stride = v.byteStride ?? 0, out = a.componentType === 5126 ? new Float32Array(a.count * n) : new Uint32Array(a.count * n);
        const bytes = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[a.componentType]!, step = stride || bytes * n;
        const bdv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
        for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++)
        {
            const at = start + k * step + c * bytes;
            let x: number;
            switch (a.componentType)
            {
                case 5126: x = bdv.getFloat32(at, true); break;
                case 5125: x = bdv.getUint32(at, true); break;
                case 5123: x = bdv.getUint16(at, true); if (a.normalized) x /= 65535; break;
                case 5121: x = bdv.getUint8(at); if (a.normalized) x /= 255; break;
                case 5122: x = bdv.getInt16(at, true); if (a.normalized) x = Math.max(-1, x / 32767); break;
                default: x = bdv.getInt8(at); if (a.normalized) x = Math.max(-1, x / 127);
            }
            out[k * n + c] = x;
        }
        // normalized integer colours read as floats
        return a.componentType !== 5126 && a.normalized ? Float32Array.from(out) : out;
    };
    const out: GlbPart[] = [];
    const walk = (i: number, parent: number[]) => {
        const n = json.nodes[i], m = mul(parent, local(n));
        if (n.mesh !== undefined && n.skin === undefined)
            for (const p of json.meshes[n.mesh].primitives)
            {
                if ((p.mode ?? 4) !== 4) continue;
                const P = read(p.attributes.POSITION) as Float32Array, N = p.attributes.NORMAL !== undefined ? read(p.attributes.NORMAL) as Float32Array : new Float32Array(P.length);
                const pos = new Float32Array(P.length), nor = new Float32Array(N.length);
                for (let v = 0; v < P.length; v += 3)
                {
                    const [x, y, z] = [P[v], P[v + 1], P[v + 2]], [a, b, c] = [N[v], N[v + 1], N[v + 2]];
                    pos[v] = m[0] * x + m[4] * y + m[8] * z + m[12]; pos[v + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]; pos[v + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
                    const nx = m[0] * a + m[4] * b + m[8] * c, ny = m[1] * a + m[5] * b + m[9] * c, nz = m[2] * a + m[6] * b + m[10] * c, l = Math.hypot(nx, ny, nz) || 1;
                    nor[v] = nx / l; nor[v + 1] = ny / l; nor[v + 2] = nz / l;
                }
                const mat = p.material !== undefined ? json.materials?.[p.material] : undefined, base = mat?.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1, 1];
                const count = P.length / 3, colors = new Float32Array(count * 4);
                const C = p.attributes.COLOR_0 !== undefined ? read(p.attributes.COLOR_0) as Float32Array : undefined, cn = C ? C.length / count : 0;
                for (let k = 0; k < count; k++) for (let c = 0; c < 4; c++) colors[k * 4 + c] = (C && c < cn ? C[k * cn + c] : 1) * base[c];
                out.push({
                    node: n.name ?? `node${i}`, material: mat?.name, positions: pos, normals: nor, colors,
                    uvs: p.attributes.TEXCOORD_0 !== undefined ? read(p.attributes.TEXCOORD_0) as Float32Array : undefined,
                    indices: p.indices !== undefined ? Uint32Array.from(read(p.indices)) : undefined,
                });
            }
        for (const c of n.children ?? []) walk(c, m);
    };
    for (const r of json.scenes?.[json.scene ?? 0]?.nodes ?? json.nodes.map((_, i) => i)) walk(r, IDENTITY);
    return out;
}

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function local(n: Json["nodes"][number]): number[] {
    if (n.matrix) return n.matrix;
    const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1], [sx, sy, sz] = n.scale ?? [1, 1, 1], t = n.translation ?? [0, 0, 0];
    return [
        (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
        2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
        2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
        t[0], t[1], t[2], 1,
    ];
}
function mul(a: number[], b: number[]): number[] {
    const o = new Array(16).fill(0);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
    return o;
}
