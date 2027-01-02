// Рисует тело для экранов: node tools/art/render.mjs <папка BodyParts3D> [имя,имя] [--draft папка]
// Кости и кожа: BodyParts3D 4.0, © The Database Center for Life Science, CC BY 4.0. Что скачать: tools/art/README.md
// Углы берутся из src/cv/exercises.ts, как и у плоской фигуры. Результат: public/img/*.webp и src/ui/body.ts
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { openChrome } from './chrome.mjs'
import passes from './passes.mjs'
import { normals } from './mesh.mjs'
import { bend, moved, pose, weigh } from './pose.mjs'
import { remesh } from './volume.mjs'
import { cross, dot, loadBody, mul, norm, sub } from './rig.mjs'

const HERE = import.meta.dirname, ROOT = process.env.TIREK ?? path.join(HERE, '../..')
const { EXERCISES } = await import(pathToFileURL(path.join(ROOT, 'src/cv/exercises.ts')))
const { poseAngles } = await import(pathToFileURL(path.join(ROOT, 'src/figure.ts')))
const at = process.argv.indexOf('--draft'), draft = at > 0 ? process.argv[at + 1] : null
const [raw, list] = process.argv.slice(2), only = list && !list.startsWith('--') ? list.split(',') : null
if (!raw) throw new Error('Укажи папку с BodyParts3D, см. tools/art/README.md')
// Часть картинок без body.ts разойдётся с точками суставов
if (at > 0 && !draft) throw new Error('После --draft укажи папку')
if (only && !draft) throw new Error('Отдельные позы рисуются только с --draft')
const rad = (d) => (d * Math.PI) / 180, sin = (d) => Math.sin(rad(d)), cos = (d) => Math.cos(rad(d))

// Что рисуем. az: поворот камеры от лица (0) к рабочему боку (90)
const [squat, armRaise, kneeBend] = ['squat', 'arm-raise', 'knee-flexion'].map((id) => EXERCISES.find((e) => e.id === id))
const bendOf = (e) => 180 - poseAngles(e).target
const sq = bendOf(squat), kn = bendOf(kneeBend), up = poseAngles(armRaise).target
const deep = { thigh: sq * 0.6, knee: sq, yaw: 8, toe: 2, arm: sq * 0.95, out: 3, elbow: 6, palm: 100 }
const STAND = { work: {}, other: {} }
const SHOTS = {
  'squat-target': { pose: { lean: sq * 0.35, work: deep, other: deep }, az: 66, el: 6, joint: 'knee' },
  'stand-side': { pose: STAND, az: 64, el: 4, joint: 'knee' },
  'arm-target': { pose: { work: { out: up, elbow: 3, palm: 15 }, other: {} }, az: -14, el: 3, joint: 'shoulder' },
  'stand-front': { pose: STAND, az: -14, el: 3, joint: 'shoulder' },
  'knee-target': { pose: { work: { knee: kn, lifted: true }, other: {} }, az: 66, el: 4, joint: 'knee' },
  'knee-close': { pose: { work: { thigh: 62, knee: sq, arm: 120 }, other: { thigh: -40, arm: 120 } }, az: 74, el: 6, joint: 'knee', cut: 0.34 },
}
const WORK = { knee: /^L(thigh|shank|patella|foot)$/, shoulder: /^L(arm|ulna|radius|hand)$/ }

function view(name, joints) {
  const { az, el, joint, cut = 0 } = SHOTS[name], J = joints[joint], isKnee = joint === 'knee'
  const fwd = norm([-sin(az) * cos(el), -sin(el), -cos(az) * cos(el)]), right = norm(cross(fwd, [0, 1, 0])), upv = cross(right, fwd)
  // Сектор: у колена от продолжения бедра к голени, у плеча от корпуса к руке
  const from = isKnee ? norm(sub(J, joints.hip)) : [0, -1, 0], end = isKnee ? norm(sub(joints.ankle, J)) : norm(sub(joints.elbow, J))
  const sweep = Math.acos(Math.min(1, dot(from, end))), side = sweep > 0.3 ? norm(sub(end, mul(from, dot(from, end)))) : [0, 0, -1]
  const center = cut ? J : [J[0] * 0.3, 0.88, name === 'squat-target' ? 0.06 : 0]
  return { J, from, side, n: cross(from, side), sweep: sweep > 0.3 ? sweep : 0, radius: isKnee ? 0.25 : 0.27, fwd, right, upv, eye: sub(center, mul(fwd, 1.6)), center }
}

console.time('сетки')
const body = loadBody(raw), W = weigh(body.skin)
console.timeEnd('сетки')
// Стоя большой палец впереди мизинца, ладони к бёдрам: знак поворота предплечья легко перепутать
for (const [k, side] of [['L', 'left'], ['R', 'right']]) {
  const z = (name) => { const b = body.bones.find((x) => x.title === `${side} ${name} metacarpal bone`); return moved(b, pose(body.joints, STAND).M[k + 'hand']).v[2] }
  if (z('first') < z('fifth') + 0.02) throw new Error(`Кисть вывернута: ${side}`)
}
// Треугольники подряд: точка, нормаль, вид
function flat(meshes) {
  const out = new Float32Array(meshes.reduce((n, { m }) => n + m.f.length, 0) * 7)
  let o = 0
  for (const { m, kind } of meshes) { const n = normals(m); for (const i of m.f) { out.set([m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2], n[i * 3], n[i * 3 + 1], n[i * 3 + 2], kind], o); o += 7 } }
  return out
}
let packed
const server = http.createServer((_, r) => { r.writeHead(200, { 'access-control-allow-origin': '*' }); r.end(packed) })
await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
const chrome = await openChrome(['--use-angle=d3d11'])
const bodies = {}
try {
  await chrome.run(`(${passes})()`)
  for (const name of only ?? Object.keys(SHOTS)) {
    const started = Date.now(), { joint, cut = 0 } = SHOTS[name], { M, at: { groin, ...joints } } = pose(body.joints, SHOTS[name].pose), s = view(name, joints)
    const bones = flat(body.bones.map((b) => ({ m: moved(b, M[b.seg]), kind: b.soft ? 3 : b.seg === 'skull' ? 4 : WORK[joint].test(b.seg) ? 1 : 2 })))
    const skin = flat([{ m: remesh(bend(body.skin, W, M), groin), kind: 1 }])
    packed = Buffer.concat([Buffer.from(Uint32Array.of(bones.length / 7, skin.length / 7).buffer), Buffer.from(bones.buffer), Buffer.from(skin.buffer)])
    const scale = cut ? 0.36 : 0.98, h = cut ? 960 : 800, w = h
    const { data, crop, ...size } = await chrome.run(`render(${JSON.stringify({ url: `http://127.0.0.1:${server.address().port}/`, s, w, h, ss: 4, scale, outH: cut ? 760 : 720, quality: 0.74, cut })})`)
    const dir = draft ?? path.join(ROOT, 'public/img')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, `${name}.webp`), Buffer.from(data, 'base64'))
    // Где на картинке суставы, в процентах: к ним тянутся подписи
    const spot = (p) => { const q = sub(p, s.center), x = w / 2 + (dot(q, s.right) / scale) * (h / 2), y = h / 2 - (dot(q, s.upv) / scale) * (h / 2); return [((x - crop[0]) / (crop[2] - crop[0])) * 100, ((y - crop[1]) / (crop[3] - crop[1])) * 100].map((v) => Math.round(v * 10) / 10) }
    bodies[name] = { ...size, points: Object.fromEntries(Object.entries(joints).map(([k, p]) => [k, spot(p)])) }
    console.log(name, `${size.w}×${size.h}`, `${(Buffer.byteLength(data, 'base64') / 1024).toFixed(1)} КБ`, `${Date.now() - started} мс`)
  }
} finally {
  await chrome.close(); server.close()
}
if (!draft && !only) fs.writeFileSync(path.join(ROOT, 'src/ui/body.ts'), `// Создан tools/art/render.mjs, руками не править. Точки суставов в процентах от картинки\nexport const BODIES = ${JSON.stringify(bodies, null, 2)}\n`)
