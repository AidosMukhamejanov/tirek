// Поза: движение каждой части тела, потом кожа
import { about, add, apply, between, cross, DEG, dot, len, mul, norm, rot, sub, times, turn } from './rig.mjs'
import { normals, smooth } from './mesh.mjs'

const sin = (d) => Math.sin(d * DEG), cos = (d) => Math.cos(d * DEG)

// work и other это рабочая (+x) и вторая сторона. Градусы: lean наклон корпуса; thigh сгибание бедра от вертикали, yaw разворот;
// knee сгибание; arm вперёд, out в сторону; elbow сгибание; palm поворот кисти внутрь из анатомической стойки (ладонь вперёд): 0 ладонь вперёд, 90 ладонь к бедру, большой палец вперёд
export function pose(J, { lean = 0, work = {}, other = {} }) {
  const M = {}, at = {}
  const pelvis = mul(add(J.L.hip, J.R.hip), 0.5)
  const T = (M.trunk = about(turn([1, 0, 0], lean), pelvis))
  // Взгляд остаётся вперёд: разгибание поровну на все шейные позвонки
  let up = T, R = T.R
  ;['c7', 'c6', 'c5', 'c4', 'c3', 'c2', 'c1', 'skull'].forEach((seg, i) => {
    const c = i < 7 ? J.neck[i] : J.atlas
    R = times(R, turn([1, 0, 0], (-lean * 0.62) / 8))
    up = M[seg] = about(R, c, apply(up, c))
  })
  for (const [k, m] of [['L', work], ['R', other]]) {
    const { s, ...j } = J[k], { thigh = 0, yaw = 0, knee = 0, lifted, toe = 0, arm = 0, out = 9, elbow = 8, palm = 75 } = m
    // Нога
    const th = (M[k + 'thigh'] = about(times(turn([0, 1, 0], s * yaw), turn([1, 0, 0], -thigh)), j.hip, apply(T, j.hip)))
    const sh = (M[k + 'shank'] = about(times(th.R, turn(j.kneeAxis, knee)), j.knee, apply(th, j.knee)))
    M[k + 'foot'] = about(lifted ? times(sh.R, turn([1, 0, 0], 12)) : turn([0, 1, 0], s * toe), j.ankle, apply(sh, j.ankle))
    M[k + 'patella'] = kneecap(j, th, sh, knee)
    // Плечевой пояс: на каждые 3° отведения 1° даёт лопатка (плечелопаточный ритм)
    const dir = [s * sin(out), -cos(out) * cos(arm), cos(out) * sin(arm)]
    const raise = Math.acos(Math.max(-1, Math.min(1, -dot(dir, rot(T.R, [0, 1, 0]))))) / DEG, share = Math.max(0, raise - 25) / 3, side = Math.abs(dir[0])
    const cl = (M[k + 'clavicle'] = about(times(T.R, turn([0, 0, 1], s * share * 0.35)), j.sc, apply(T, j.sc)))
    const sc = (M[k + 'scapula'] = about(times(T.R, times(turn([0, 1, 0], -s * 12 * (1 - side) * Math.min(1, raise / 60)), turn([0, 0, 1], s * share))), j.ac, apply(cl, j.ac)))
    const hu = (M[k + 'arm'] = about(times(between(rot(T.R, norm(sub(j.elbow, j.shoulder))), dir), T.R), j.shoulder, apply(sc, j.shoulder)))
    const now = Math.acos(dot(norm(sub(j.elbow, j.shoulder)), norm(sub(j.wrist, j.elbow)))) / DEG
    const ul = (M[k + 'ulna'] = about(times(hu.R, turn(j.elbowAxis, now - elbow)), j.elbow, apply(hu, j.elbow)))
    // Пронация: лучевая кость с кистью вращается вокруг локтевой
    const spin = turn(sub(j.ulnaEnd, j.radiusTop), s * palm)
    M[k + 'radius'] = M[k + 'hand'] = about(times(ul.R, spin), j.radiusTop, apply(ul, j.radiusTop))
    if (k === 'L') Object.assign(at, { hip: apply(th, j.hip), knee: apply(sh, j.knee), ankle: apply(sh, j.ankle), shoulder: apply(hu, j.shoulder), elbow: apply(ul, j.elbow), wrist: apply(M.Lradius, j.wrist) })
  }
  // Стоим на полу: подошва в наборе на −0,078
  const floor = Math.min(...['L', 'R'].filter((k) => !(k === 'L' ? work : other).lifted).map((k) => apply(M[k + 'foot'], J[k].ankle)[1] - J[k].ankle[1])) - 0.078
  for (const k in M) M[k] = { R: M[k].R, t: sub(M[k].t, [0, floor, 0]) }
  for (const k in at) at[k] = sub(at[k], [0, floor, 0])
  at.groin = apply(M.trunk, add(pelvis, [0, -0.05, 0.05]))
  return { M, at }
}

// Надколенник скользит по бедру, а связка до бугристости большеберцовой кости не растягивается
function kneecap(j, th, sh, knee) {
  if (knee < 1) return th
  const rest = len(sub(j.pole, j.tuber)), tuber = apply(sh, j.tuber)
  const ray = (deg) => norm(rot(turn(j.kneeAxis, deg), sub(j.patella, j.knee)))
  const place = (deg, push) => about(times(th.R, turn(j.kneeAxis, deg)), j.knee, add(apply(th, j.knee), rot(th.R, mul(ray(deg), push))))
  const gap = (M) => { let g = 1; for (let i = 0; i < j.patellaPts.length; i += 12) { const p = apply(M, j.patellaPts[i]); for (let q = 0; q < front.length; q += 2) g = Math.min(g, len(sub(p, front[q]))) } return g }
  const front = j.femurFront.filter((_, i) => i % 3 === 0).map((p) => apply(th, p)), want = restGap(j)
  let M
  for (let push = -0.012; push < 0.02; push += 0.001) {
    let a = 0, b = knee
    for (let i = 0; i < 20; i++) { const c = (a + b) / 2; if (len(sub(apply(place(c, push), j.pole), tuber)) > rest) a = c; else b = c }
    M = place(a, push)
    if (gap(M) >= want) break
  }
  return M
}
const restGap = (j) => { let g = 1; for (let i = 0; i < j.patellaPts.length; i += 12) for (let q = 0; q < j.femurFront.length; q += 6) g = Math.min(g, len(sub(j.patellaPts[i], j.femurFront[q]))); return Math.max(0.003, Math.min(g, 0.006)) }

// Веса кожи: от ближайшей кости, мягко размытые по поверхности
export function weigh({ nb, segs, label }, soft = 45) {
  const n = label.length, W = new Float32Array(n * segs.length)
  for (let s = 0; s < segs.length; s++) { const w = smooth(Float64Array.from(label, (l) => +(l === s)), 1, nb, soft, 0.6); for (let i = 0; i < n; i++) W[i * segs.length + s] = w[i] }
  return W
}

// Кожа в позе. Сначала обычное смешение движений, потом сглаживание с возвратом мелкой формы (delta mush):
// без него колено и пах складываются, как согнутая трубка
export function bend({ m, nb, segs }, W, M) {
  const n = m.v.length / 3, S = segs.length, v = new Float64Array(n * 3)
  for (let i = 0; i < n; i++) for (let s = 0; s < S; s++) {
    const w = W[i * S + s]
    if (w < 1e-4) continue
    const { R, t } = M[segs[s]], a = i * 3, [x, y, z] = [m.v[a], m.v[a + 1], m.v[a + 2]]
    v[a] += w * (R[0] * x + R[1] * y + R[2] * z + t[0]); v[a + 1] += w * (R[3] * x + R[4] * y + R[5] * z + t[1]); v[a + 2] += w * (R[6] * x + R[7] * y + R[8] * z + t[2])
  }
  const STEPS = 30, a = smooth(m.v, 3, nb, STEPS), b = smooth(v, 3, nb, STEPS)
  const fa = frames(a, m.f, nb), fb = frames(b, m.f, nb), out = new Float64Array(n * 3)
  for (let i = 0; i < n; i++) {
    const rest = fa(i), e = fb(i)
    if (!rest || !e) { for (let k = 0; k < 3; k++) out[i * 3 + k] = b[i * 3 + k]; continue }
    const d = [0, 1, 2].map((k) => m.v[i * 3 + k] - a[i * 3 + k]), l = rest.map((q) => dot(q, d))
    for (let k = 0; k < 3; k++) out[i * 3 + k] = b[i * 3 + k] + e[0][k] * l[0] + e[1][k] * l[1] + e[2][k] * l[2]
  }
  return { v: out, f: m.f }
}
function frames(v, f, nb) {
  const n = normals({ v, f })
  return (i) => {
    const N = [n[i * 3], n[i * 3 + 1], n[i * 3 + 2]], j = nb.list[nb.start[i]], e = [0, 1, 2].map((k) => v[j * 3 + k] - v[i * 3 + k])
    const flat = sub(e, mul(N, dot(e, N)))
    if (!(len(flat) > 1e-7)) return null // сосед слился с точкой: направления нет
    const X = norm(flat)
    return [X, cross(N, X), N]
  }
}
export const moved = ({ v, f }, { R, t }) => {
  const o = new Float64Array(v.length)
  for (let i = 0; i < v.length; i += 3) { const [x, y, z] = [v[i], v[i + 1], v[i + 2]]; o[i] = R[0] * x + R[1] * y + R[2] * z + t[0]; o[i + 1] = R[3] * x + R[4] * y + R[5] * z + t[1]; o[i + 2] = R[6] * x + R[7] * y + R[8] * z + t[2] }
  return { v: o, f }
}
