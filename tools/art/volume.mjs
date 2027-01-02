// Кожа в позе складывается и проходит сквозь себя под коленом и в паху. Заполняем ею объём и снимаем новую поверхность
import { smooth, neighbours } from './mesh.mjs'

const H = 0.003 // шаг сетки, м

export function remesh({ v, f }, groin) {
  const lo = [9, 9, 9], hi = [-9, -9, -9]
  for (const i of f) for (let d = 0; d < 3; d++) { lo[d] = Math.min(lo[d], v[i * 3 + d]); hi[d] = Math.max(hi[d], v[i * 3 + d]) }
  const o = lo.map((x) => x - 5 * H), [nx, ny, nz] = hi.map((x, d) => Math.ceil((x - o[d]) / H) + 6), cols = Array(nx * ny)
  // Луч вдоль z в каждом столбце: вход и выход из тела по знаку нормали
  for (let i = 0; i < f.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((d) => (v[f[i + k] * 3 + d] - o[d]) / H))
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    if (Math.abs(area) < 1e-9) continue
    const inside = (p, q, x, y) => ((q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0])) / area
    for (let y = Math.ceil(Math.min(a[1], b[1], c[1])); y <= Math.max(a[1], b[1], c[1]); y++) for (let x = Math.ceil(Math.min(a[0], b[0], c[0])); x <= Math.max(a[0], b[0], c[0]); x++) {
      const X = x + 1.3e-4, Y = y + 2.1e-4, w = inside(a, b, X, Y), u = inside(b, c, X, Y), t = inside(c, a, X, Y)
      if (w < 0 || u < 0 || t < 0) continue
      ;(cols[y * nx + x] ??= []).push([u * a[2] + t * b[2] + w * c[2], Math.sign(area)])
    }
  }
  let g = new Float32Array(nx * ny * nz)
  const at = (x, y, z) => (y * nx + x) * nz + z
  cols.forEach((hits, k) => {
    hits.sort((p, q) => p[0] - q[0])
    let n = 0
    hits.forEach(([z, s], i) => { n += s; if (n < 0 && i < hits.length - 1) for (let q = Math.ceil(z); q <= hits[i + 1][0]; q++) g[k * nz + q] = 1 })
  })
  for (const step of [1, nz, nx * nz, 1, nz, nx * nz]) { const b = new Float32Array(g.length); for (let i = step; i < g.length - step; i++) b[i] = (g[i - step] + 2 * g[i] + g[i + step]) / 4; g = b }
  // Поверхность: вершина в каждой ячейке, где объём меняется (surface nets)
  const id = new Int32Array(g.length).fill(-1), out = [], tri = []
  for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) for (let z = 0, i = at(x, y, 0); z < nz - 1; z++, i++) {
    const c = [g[i], g[i + 1], g[i + nz], g[i + nz + 1], g[i + nx * nz], g[i + nx * nz + 1], g[i + nx * nz + nz], g[i + nx * nz + nz + 1]]
    const n = c.reduce((s, q) => s + (q > 0.5), 0)
    if (!n || n === 8) continue
    const p = [0, 0, 0]; let k = 0
    for (let a = 0; a < 8; a++) for (const d of [1, 2, 4]) { const b = a | d; if (a === b || c[a] > 0.5 === c[b] > 0.5) continue; const t = (0.5 - c[a]) / (c[b] - c[a]); p[0] += ((a >> 1) & 1) + (d === 2 ? t : 0); p[1] += (a >> 2) + (d === 4 ? t : 0); p[2] += (a & 1) + (d === 1 ? t : 0); k++ }
    id[i] = out.length / 3
    out.push(o[0] + (x + p[0] / k) * H, o[1] + (y + p[1] / k) * H, o[2] + (z + p[2] / k) * H)
  }
  for (let i = nx * nz; i < g.length; i++) {
    if (id[i] < 0) continue
    // Ребро вдоль каждой оси и четыре ячейки вокруг него. Оси x, y, z идут с шагами nz, nx·nz, 1
    for (const [d, a, b] of [[nz, nx * nz, 1], [nx * nz, 1, nz], [1, nz, nx * nz]]) {
      if (g[i] > 0.5 === g[i + d] > 0.5) continue
      const q = [id[i], id[i - a], id[i - a - b], id[i - b]]
      if (q.some((n) => n === undefined || n < 0)) continue
      if (g[i] > 0.5) tri.push(q[0], q[1], q[2], q[0], q[2], q[3]); else tri.push(q[0], q[2], q[1], q[0], q[3], q[2])
    }
  }
  const m = { v: Float64Array.from(out), f: Uint32Array.from(tri) }
  const nb = neighbours(m)
  m.v = smooth(m.v, 3, nb, 8, 0.5)
  // Складка в паху мнётся: разглаживаем её отдельно
  m.v = smooth(m.v, 3, nb, 120, (i) => 0.6 * Math.max(0, Math.min(1, (0.16 - Math.hypot(...groin.map((g, d) => m.v[i * 3 + d] - g))) / 0.06)))
  return m
}

// Дырки в коже: веер к середине края. side: край идёт по руке и по боку, затягиваем их отдельно
export function patch({ v, f }, side) {
  const edge = new Map(), nv = [...v], nf = [...f]
  for (let i = 0; i < f.length; i += 3) for (let k = 0; k < 3; k++) { const a = f[i + k], b = f[i + (k + 1) % 3]; if (!edge.delete(`${b},${a}`)) edge.set(`${a},${b}`, [a, b]) }
  const next = new Map() // край дырки обходится навстречу. Две дырки могут касаться в одной точке
  for (const [a, b] of edge.values()) { if (!next.has(b)) next.set(b, []); next.get(b).push(a) }
  const step = (a) => { const to = next.get(a), b = to?.pop(); if (to && !to.length) next.delete(a); return b }
  const fan = (ring) => {
    const c = nv.length / 3
    for (let d = 0; d < 3; d++) nv.push(ring.reduce((s, i) => s + v[i * 3 + d], 0) / ring.length)
    ring.forEach((i, k) => nf.push(i, ring[(k + 1) % ring.length], c))
  }
  while (next.size) {
    const first = next.keys().next().value, ring = [first]
    let a = step(first)
    while (a !== undefined && a !== first) { ring.push(a); a = step(a) }
    if (a !== first) continue
    const n = ring.length, on = ring.map((i) => (side?.[i] ? 1 : -1))
    let best = [0, 0, 0]
    for (let i = 0; i < n; i++) for (let k = 0, sum = 0; k < n; k++) { sum += on[(i + k) % n]; if (sum > best[0]) best = [sum, i, k] }
    const [, i, k] = best, at = (q) => ring[(i + q + n) % n]
    if (!best[0] || k > n - 4) fan(ring)
    else { fan(Array.from({ length: k + 1 }, (_, q) => at(q))); fan(Array.from({ length: n - k + 1 }, (_, q) => at(k + q))) }
  }
  return { v: Float64Array.from(nv), f: Uint32Array.from(nf) }
}
