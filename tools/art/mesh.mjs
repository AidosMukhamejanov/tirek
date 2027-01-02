// Сетки BodyParts3D: чтение архива, сшивка вершин, сглаживание. Без библиотек
import fs from 'node:fs'
import zlib from 'node:zlib'

// Архив с OBJ: имя файла (FJ…) -> текст
export function openZip(file) {
  const b = fs.readFileSync(file)
  let end = b.length - 22
  while (b.readUInt32LE(end) !== 0x06054b50) end--
  const files = new Map()
  for (let i = 0, p = b.readUInt32LE(end + 16); i < b.readUInt16LE(end + 10); i++) {
    const n = b.readUInt16LE(p + 28), name = b.toString('latin1', p + 46, p + 46 + n)
    files.set(name.split('/').pop().replace('.obj', ''), { at: b.readUInt32LE(p + 42), size: b.readUInt32LE(p + 20), packed: b.readUInt16LE(p + 10) })
    p += 46 + n + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32)
  }
  return (id) => {
    const { at, size, packed } = files.get(id)
    const start = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28), data = b.subarray(start, start + size)
    return (packed ? zlib.inflateRawSync(data) : data).toString('latin1')
  }
}

// Метры, x к левой руке, y вверх, z вперёд. Совпавшие вершины сшиты
export function parse(text) {
  const v = [], f = [], ids = [], seen = new Map()
  for (const line of text.split('\n')) {
    if (line.startsWith('v ')) {
      const [x, y, z] = line.trim().split(/\s+/).slice(1).map(Number)
      const key = `${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)}`
      if (!seen.has(key)) { seen.set(key, v.length / 3); v.push(x / 1000, z / 1000, -y / 1000) }
      ids.push(seen.get(key))
    } else if (line.startsWith('f ')) {
      const t = line.trim().split(/\s+/).slice(1).map((s) => ids[parseInt(s) - 1])
      if (t[0] !== t[1] && t[1] !== t[2] && t[0] !== t[2]) f.push(...t)
    }
  }
  return { v: Float64Array.from(v), f: Uint32Array.from(f) }
}

export function normals({ v, f }) {
  const n = new Float64Array(v.length)
  for (let i = 0; i < f.length; i += 3) {
    const [a, b, c] = [f[i] * 3, f[i + 1] * 3, f[i + 2] * 3]
    const [ux, uy, uz, wx, wy, wz] = [v[b] - v[a], v[b + 1] - v[a + 1], v[b + 2] - v[a + 2], v[c] - v[a], v[c + 1] - v[a + 1], v[c + 2] - v[a + 2]]
    const q = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx]
    for (const k of [a, b, c]) { n[k] += q[0]; n[k + 1] += q[1]; n[k + 2] += q[2] }
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l }
  return n
}

// Соседи вершин одним массивом: start[i]..start[i+1]
export function neighbours({ v, f }) {
  const sets = Array.from({ length: v.length / 3 }, () => new Set())
  for (let i = 0; i < f.length; i += 3) for (let k = 0; k < 3; k++) { const a = f[i + k], b = f[i + (k + 1) % 3]; sets[a].add(b); sets[b].add(a) }
  const start = new Uint32Array(sets.length + 1)
  sets.forEach((s, i) => { start[i + 1] = start[i] + s.size })
  return { start, list: Uint32Array.from(sets.flatMap((s) => [...s])) }
}

// Усреднение по соседям: dim чисел на вершину, k вес соседей (число или функция от вершины)
export function smooth(data, dim, { start, list }, steps, k = 0.5) {
  let a = Float64Array.from(data), b = new Float64Array(a.length)
  for (let s = 0; s < steps; s++) {
    for (let i = 0; i < start.length - 1; i++) {
      const n = start[i + 1] - start[i], w = n ? (typeof k === 'function' ? k(i) : k) : 0
      for (let d = 0; d < dim; d++) {
        let sum = 0
        for (let j = start[i]; j < start[i + 1]; j++) sum += a[list[j] * dim + d]
        b[i * dim + d] = a[i * dim + d] * (1 - w) + (n ? (sum / n) * w : 0)
      }
    }
    [a, b] = [b, a]
  }
  return a
}

// Оставить треугольники, у которых все вершины подходят
export function keep({ v, f }, ok) {
  const map = new Int32Array(v.length / 3).fill(-1), nv = [], nf = []
  for (let i = 0; i < f.length; i += 3) {
    if (!(ok(f[i]) && ok(f[i + 1]) && ok(f[i + 2]))) continue
    for (let k = 0; k < 3; k++) { const a = f[i + k]; if (map[a] < 0) { map[a] = nv.length / 3; nv.push(v[a * 3], v[a * 3 + 1], v[a * 3 + 2]) } nf.push(map[a]) }
  }
  return { v: Float64Array.from(nv), f: Uint32Array.from(nf) }
}

// Подразделение Лупа: вчетверо больше треугольников, кость гладкая и на крупном плане
export function loop({ v, f }) {
  const edges = new Map(), V = v.length / 3, mid = [], key = (a, b) => (a < b ? a * 1e7 + b : b * 1e7 + a)
  for (let i = 0; i < f.length; i += 3) for (let k = 0; k < 3; k++) {
    const a = f[i + k], b = f[i + (k + 1) % 3], c = f[i + (k + 2) % 3], e = edges.get(key(a, b))
    if (e) e.far.push(c); else edges.set(key(a, b), { a, b, far: [c], id: V + edges.size })
  }
  const around = Array.from({ length: V }, () => []), rim = Array.from({ length: V }, () => [])
  for (const { a, b, far } of edges.values()) { around[a].push(b); around[b].push(a); if (far.length === 1) { rim[a].push(b); rim[b].push(a) } }
  const out = new Float64Array((V + edges.size) * 3)
  for (let i = 0; i < V; i++) for (let d = 0; d < 3; d++) {
    const ring = rim[i].length === 2 ? rim[i] : around[i], n = ring.length
    const w = rim[i].length === 2 ? 1 / 8 : n ? (5 / 8 - (3 / 8 + Math.cos((2 * Math.PI) / n) / 4) ** 2) / n : 0
    out[i * 3 + d] = v[i * 3 + d] * (1 - n * w) + ring.reduce((s, j) => s + v[j * 3 + d], 0) * w
  }
  for (const { a, b, far, id } of edges.values()) for (let d = 0; d < 3; d++) {
    out[id * 3 + d] = far.length === 2 ? (v[a * 3 + d] + v[b * 3 + d]) * 0.375 + (v[far[0] * 3 + d] + v[far[1] * 3 + d]) * 0.125 : (v[a * 3 + d] + v[b * 3 + d]) / 2
  }
  for (let i = 0; i < f.length; i += 3) {
    const [a, b, c] = [f[i], f[i + 1], f[i + 2]], [x, y, z] = [key(a, b), key(b, c), key(c, a)].map((k) => edges.get(k).id)
    mid.push(a, x, z, x, b, y, z, y, c, x, y, z)
  }
  return { v: out, f: Uint32Array.from(mid) }
}
