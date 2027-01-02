// Скелет и кожа BodyParts3D: какая кость к какой части тела относится, где суставы, как они гнутся
import fs from 'node:fs'
import path from 'node:path'
import { patch } from './volume.mjs'
import { keep, loop, neighbours, normals, openZip, parse, smooth } from './mesh.mjs'

// ── Векторы и повороты. Человек смотрит вдоль +z, +x его левая рука ──
export const add = (a, b) => a.map((v, i) => v + b[i]), mul = (a, k) => a.map((v) => v * k), dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0)
export const sub = (a, b) => a.map((v, i) => v - b[i]), len = (a) => Math.hypot(...a), norm = (a) => mul(a, 1 / len(a))
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const DEG = Math.PI / 180, ONE = [1, 0, 0, 0, 1, 0, 0, 0, 1]
const rot = (R, p) => [R[0] * p[0] + R[1] * p[1] + R[2] * p[2], R[3] * p[0] + R[4] * p[1] + R[5] * p[2], R[6] * p[0] + R[7] * p[1] + R[8] * p[2]]
const times = (A, B) => A.map((_, i) => { const r = (i / 3 | 0) * 3, c = i % 3; return A[r] * B[c] + A[r + 1] * B[c + 3] + A[r + 2] * B[c + 6] })
function turn(axis, deg) {
  const [x, y, z] = norm(axis), c = Math.cos(deg * DEG), s = Math.sin(deg * DEG), t = 1 - c
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c]
}
const between = (a, b) => { const k = cross(a, b); return len(k) < 1e-6 ? ONE : turn(k, Math.atan2(len(k), dot(a, b)) / DEG) }
// Движение части тела: x -> R·x + t. about: поворот вокруг точки, которая сама уже переехала в to
const about = (R, from, to = from) => ({ R, t: sub(to, rot(R, from)) })
export const apply = ({ R, t }, p) => add(rot(R, p), t)

// ── Кости по частям тела ──
const ORDER = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh']
function segment(name) {
  const s = /\bleft\b/.test(name) ? 'L' : /\bright\b/.test(name) ? 'R' : ''
  const neck = /\batlas\b/.test(name) ? 1 : /\baxis\b/.test(name) ? 2 : / cervical vertebra/.test(name) ? ORDER.findIndex((o) => name.includes(o)) + 1 : /hyoid/.test(name) ? 4 : 0
  if (neck) return `c${neck}`
  if (/femur/.test(name)) return s + 'thigh'
  if (/tibia|fibula/.test(name)) return s + 'shank'
  if (/patella/.test(name)) return s + 'patella'
  if (/calcaneus|talus|cuboid|cuneiform|navicular|metatarsal|toe\b|foot/.test(name)) return s + 'foot'
  if (/scapula/.test(name)) return s + 'scapula'
  if (/clavicle/.test(name)) return s + 'clavicle'
  if (/humerus/.test(name)) return s + 'arm'
  if (/ulna/.test(name)) return s + 'ulna'
  if (/radius/.test(name)) return s + 'radius'
  if (/scaphoid|lunate|triquetral|pisiform|trapezi|trapezoid|capitate|hamate|metacarpal|finger|thumb/.test(name)) return s + 'hand'
  if (/thoracic|lumbar|sacrum|rib\b|costal|sternum|manubrium|xiphoid|hip bone/.test(name)) return 'trunk'
  return 'skull'
}

const points = (v) => Array.from({ length: v.length / 3 }, (_, i) => [v[i * 3], v[i * 3 + 1], v[i * 3 + 2]])
const mean = (ps) => mul(ps.reduce(add, [0, 0, 0]), 1 / ps.length)
const best = (ps, f) => ps.reduce((a, b) => (f(b) < f(a) ? b : a))
// Центр шара по точкам его поверхности: головка бедра, головка плеча, мыщелки
function ball(ps, c, r) {
  for (let step = 0; step < 12; step++) {
    const near = ps.filter((p) => Math.abs(len(sub(p, c)) - r) < 0.004)
    const A = Array.from({ length: 4 }, () => [0, 0, 0, 0, 0])
    for (const p of near) { const row = [...mul(p, 2), 1], b = dot(p, p); for (let i = 0; i < 4; i++) { for (let j = 0; j < 4; j++) A[i][j] += row[i] * row[j]; A[i][4] += row[i] * b } }
    for (let i = 0; i < 4; i++) { const k = A.slice(i).reduce((m, r_, j) => (Math.abs(r_[i]) > Math.abs(A[m][i]) ? i + j : m), i); [A[i], A[k]] = [A[k], A[i]]; for (let j = 0; j < 4; j++) if (j !== i) { const f = A[j][i] / A[i][i]; for (let q = i; q < 5; q++) A[j][q] -= f * A[i][q] } }
    c = [0, 1, 2].map((i) => A[i][4] / A[i][i]); r = Math.sqrt(A[3][4] / A[3][3] + dot(c, c))
  }
  return { c, r }
}

export function loadBody(raw, detail = 1100) {
  const get = openZip(path.join(raw, 'isa_BP3D_4.0_obj_99.zip'))
  const groups = new Map(), name = new Map(), size = new Map()
  for (const row of fs.readFileSync(path.join(raw, 'isa_element_parts.txt'), 'utf8').split(/\r?\n/).slice(1)) {
    const [, title, file] = row.split('\t')
    if (file) { if (!groups.has(title)) groups.set(title, new Set()); groups.get(title).add(file) }
  }
  for (const [title, files] of groups) for (const f of files) if (!size.has(f) || files.size < size.get(f)) { size.set(f, files.size); name.set(f, title) }
  const files = new Set([...groups.get('bone organ'), ...groups.get('manubrium'), ...groups.get('body of sternum'), ...groups.get('xiphoid process'), ...groups.get('tooth')])
  for (const [title, set] of groups) if (set.size === 1 && /costal cartilage|intervertebral disk/.test(title)) files.add([...set][0])
  files.delete('FJ3201') // подъязычная кость записана дважды
  const bones = [...files].map((f) => {
    const title = name.get(f), seg = segment(title)
    let m = parse(get(f))
    // Мелкие и длинные кости в наборе грубые: подразделяем. Рёбра, лопатки и череп уже подробные
    for (let n = m.v.length / 3; n < detail; n *= 4) m = loop(m)
    return { title, seg, soft: /costal cartilage|disk/.test(title), ...m }
  })
  return { bones, skin: skinOf(get(groups.get('skin').values().next().value), bones), joints: findJoints(bones) }
}

function findJoints(bones) {
  const of = (re, s) => bones.filter((b) => re.test(b.title) && (!s || b.title.includes(s))).flatMap((b) => points(b.v))
  const J = {}
  for (const [k, side, s] of [['L', 'left', 1], ['R', 'right', -1]]) {
    const low = (ps, d) => { const y = Math.min(...ps.map((p) => p[1])); return ps.filter((p) => p[1] < y + d) }
    const high = (ps, d) => { const y = Math.max(...ps.map((p) => p[1])); return ps.filter((p) => p[1] > y - d) }
    const femur = of(/femur/, side), humerus = of(/humerus/, side), ulna = of(/ulna/, side), radius = of(/radius/, side), tibia = of(/tibia/, side), talus = of(/talus/, side), clav = of(/clavicle/, side), patella = of(/patella/, side)
    const inner = (ps) => best(ps, (p) => s * p[0])
    const hip = ball(high(femur, 0.07), add(inner(high(femur, 0.06)), [s * 0.022, 0, 0]), 0.023)
    const shoulder = ball(high(humerus, 0.05), add(inner(high(humerus, 0.045)), [s * 0.022, 0, 0]), 0.023)
    const end = low(femur, 0.035), mid = mean(end), back = end.filter((p) => p[2] < mid[2])
    const condyle = (q) => { const ps = back.filter((p) => q * (p[0] - mid[0]) > 0.006), b = best(ps, (p) => p[2]); return ball(ps, add(b, [0, 0, 0.02]), 0.02).c }
    const c1 = condyle(1), c2 = condyle(-1)
    const wide = low(humerus, 0.03), e1 = best(wide, (p) => p[0]), e2 = best(wide, (p) => -p[0]), ec = mean(low(humerus, 0.022))
    const front = tibia.filter((p) => p[1] > Math.max(...tibia.map((q) => q[1])) - 0.065 && p[1] < Math.max(...tibia.map((q) => q[1])) - 0.03)
    J[k] = {
      s, hip: hip.c, shoulder: shoulder.c,
      knee: mean([c1, c2]), kneeAxis: norm(mul(sub(c1, c2), c1[0] > c2[0] ? 1 : -1)),
      ankle: add(mean(high(talus, 0.012)), [0, -0.012, 0]),
      elbow: ec, elbowAxis: norm(sub(e2, e1)),
      wrist: mean(low(radius, 0.012)), radiusTop: mean(high(radius, 0.01)), ulnaEnd: mean(low(ulna, 0.01)),
      sc: inner(clav), ac: best(clav, (p) => -s * p[0]),
      patella: mean(patella), pole: best(patella, (p) => p[1]), tuber: best(front, (p) => -p[2]),
      femurFront: femur.filter((p) => p[1] < 0.55), patellaPts: patella,
    }
  }
  const vert = (i) => of(i === 1 ? /^atlas$/ : i === 2 ? /^axis$/ : new RegExp(`^${ORDER[i - 1]} cervical vertebra$`))
  J.neck = [7, 6, 5, 4, 3, 2, 1].map((i) => { const c = mean(vert(i)), y = Math.min(...vert(i).map((p) => p[1])); return [0, y, c[2] + 0.012] })
  J.atlas = add(mean(vert(1)), [0, 0.008, 0.01])
  return J
}

// ── Кожа ──
function skinOf(text, bones) {
  let m = parse(text)
  // Ближайшая кость: сетка ячеек 2 см
  const CELL = 0.02, grid = new Map(), segs = [...new Set(bones.map((b) => b.seg))], key = (x, y, z) => (x + 64) * 1e6 + (y + 64) * 1e3 + z + 64
  for (const b of bones) for (let i = 0, step = Math.max(1, Math.round(b.v.length / 3 / 900)); i < b.v.length; i += 3 * step) {
    const k = key(...[0, 1, 2].map((d) => Math.floor(b.v[i + d] / CELL)))
    if (!grid.has(k)) grid.set(k, [])
    grid.get(k).push(b.v[i], b.v[i + 1], b.v[i + 2], segs.indexOf(b.seg))
  }
  // Кисть висит у бедра: дальше своей толщины её кости кожу не тянут
  const reach = segs.map((s) => (/hand$/.test(s) ? 0.022 : /ulna|radius$/.test(s) ? 0.05 : /arm$/.test(s) ? 0.065 : 1))
  const nearest = (x, y, z) => {
    let bd = 1, bs = 0
    const c = [x, y, z].map((v) => Math.floor(v / CELL))
    for (let r = 0; r < 12 && (r - 1) * CELL < bd; r++) for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) for (let k = -r; k <= r; k++) {
      if (Math.max(Math.abs(i), Math.abs(j), Math.abs(k)) !== r) continue
      const cell = grid.get(key(c[0] + i, c[1] + j, c[2] + k))
      if (cell) for (let q = 0; q < cell.length; q += 4) { const d = Math.hypot(cell[q] - x, cell[q + 1] - y, cell[q + 2] - z); if (d < bd && d < reach[cell[q + 3]]) { bd = d; bs = cell[q + 3] } }
    }
    return [bd, bs]
  }
  // У набора кожа с толщиной. Наружный слой: шаг по нормали уводит от кости
  let nb = neighbours(m), n = normals(m)
  const out = new Float64Array(m.v.length / 3)
  for (let i = 0; i < out.length; i++) { const p = [0, 1, 2].map((d) => m.v[i * 3 + d]), q = [0, 1, 2].map((d) => n[i * 3 + d]); out[i] = nearest(...add(p, mul(q, 0.006)))[0] > nearest(...sub(p, mul(q, 0.006)))[0] ? 1 : -1 }
  const vote = smooth(out, 1, nb, 12, 0.6)
  m = patch(keep(m, (i) => vote[i] > 0))
  nb = neighbours(m)
  // Тело нейтральное: пах затянут гладкой поверхностью
const ramp = (x, a, b) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
  m.v = smooth(m.v, 3, nb, 700, (i) => { const [x, y, z] = [Math.abs(m.v[i * 3]), m.v[i * 3 + 1], m.v[i * 3 + 2]]; return ramp(x, 0.085, 0.045) * ramp(y, 0.63, 0.68) * ramp(y, 0.85, 0.80) * ramp(z, 0.05, 0.10) })
  const label = Array.from({ length: m.v.length / 3 }, (_, i) => nearest(m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2])[1])
  // В наборе рука прижата и срослась с боком: ниже подмышки разрезаем, иначе поднятая рука тянет перепонку
  const limb = label.map((l) => /arm|ulna|radius|hand/.test(segs[l]) && !/scapula/.test(segs[l]))
  const f = [], seam = new Set()
  for (let i = 0; i < m.f.length; i += 3) { const t = [m.f[i], m.f[i + 1], m.f[i + 2]], n = t.filter((k) => limb[k]).length; if (n === 0 || n === 3 || t.every((k) => m.v[k * 3 + 1] > 1.245)) f.push(...t); else t.forEach((k) => seam.add(k)) }
  const old = m.v.length / 3
  m = patch({ v: m.v, f }, limb); nb = neighbours(m)
  for (let i = label.length; i < m.v.length / 3; i++) label.push(nearest(m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2])[1])
  // Шов рваный: разглаживаем его и две полосы соседей
  for (let i = old; i < m.v.length / 3; i++) seam.add(i)
  for (let r = 0; r < 3; r++) for (const i of [...seam]) for (let j = nb.start[i]; j < nb.start[i + 1]; j++) seam.add(nb.list[j])
  m.v = smooth(m.v, 3, nb, 60, (i) => (seam.has(i) ? 0.7 : 0))
  return { m, nb, segs, label }
}

export { DEG, rot, times, turn, between, about }
