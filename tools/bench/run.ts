// Стенд счёта: один и тот же нарисованный человек с известным числом повторов для любой версии движка.
// node tools/bench/run.ts --src src
// node tools/bench/run.ts --src <старая папка src> --src src          две версии рядом
//   --set holdout   отложенный набор: на нём не настраивают, только проверяют
//   --seeds 4       прогонов на каждое сочетание    --only fast,dark    часть сценариев
//   --by fps|kind   разбивка вместо сценариев      --replay <папка>    точки с живой записи (в репозитории их нет)
import { existsSync, readFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import type { Side } from '../../src/cv/angle.ts'
import { KINDS, SCENARIOS, type Kind } from './scenarios.ts'
import { emptyScore, FPS, simulate, type Engine, type Score, type Set } from './simulate.ts'

type Task = { version: number; scenario: string; kind: Kind; side: Side; fps: number | 'uneven'; seed: number }
type Done = Task & { score: Score }

async function load(src: string): Promise<Engine> {
  const files = ['calibration', 'checkBody', 'exercises', 'measure', 'repCounter', 'stabilizer']
  const parts = await Promise.all(files.map((f) => import(pathToFileURL(join(src, 'cv', `${f}.ts`)).href)))
  return Object.assign({}, ...parts)
}

if (!isMainThread) {
  const { sources, tasks, set } = workerData as { sources: string[]; tasks: Task[]; set: Set }
  const engines = await Promise.all(sources.map(load))
  parentPort!.postMessage(tasks.map((t): Done => ({
    ...t,
    score: simulate(engines[t.version], SCENARIOS.find((s) => s.id === t.scenario)!, t.kind, t.side, t.fps, set, t.seed),
  })))
} else {
  const { values: args } = parseArgs({
    options: {
      src: { type: 'string', multiple: true, default: ['src'] },
      set: { type: 'string', default: 'main' },
      seeds: { type: 'string', default: '4' },
      only: { type: 'string' },
      by: { type: 'string', default: 'scenario' },
      replay: { type: 'string' },
    },
  })
  const sources = args.src.map((s) => resolve(s))
  const missing = sources.find((s) => !existsSync(join(s, 'cv', 'repCounter.ts')))
  if (missing) throw new Error(`Нет движка: ${missing}`)
  if (!Object.hasOwn(FPS, args.set)) throw new Error('--set: main или holdout')
  const set = args.set as Set
  const only = args.only?.split(',')
  const started = performance.now()

  const tasks: Task[] = []
  for (const s of SCENARIOS) {
    if (only && !only.includes(s.id)) continue
    for (const kind of s.kinds ?? KINDS) for (const side of ['left', 'right'] as Side[]) for (const fps of FPS[set]) {
      for (let seed = 0; seed < Math.ceil(+args.seeds / (s.heavy ? 2 : 1)); seed++) {
        for (const version of sources.keys()) tasks.push({ version, scenario: s.id, kind, side, fps, seed })
      }
    }
  }
  const threads = Math.max(1, availableParallelism() - 1)
  const results = (await Promise.all(Array.from({ length: threads }, (_, n) => new Promise<Done[]>((done, failed) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { sources, set, tasks: tasks.filter((_, i) => Math.floor(i / sources.length) % threads === n) } })
    worker.once('message', done)
    worker.once('error', failed)
  })))).flat()

  const sum = (list: Done[]): Score => {
    const all = emptyScore()
    for (const { score } of list) for (const key of Object.keys(all) as (keyof Score)[]) {
      const value = score[key]
      if (Array.isArray(value)) (all[key] as number[]).push(...value)
      else (all[key] as number) += value
    }
    return all
  }
  const at = (list: number[], share: number) => (list.length ? [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * share))] : NaN)
  const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length
  const show = (v: number, digits = 0) => (Number.isNaN(v) ? '' : v.toFixed(digits))
  const cells: [string, (s: Score) => string][] = [
    ['честных', (s) => String(s.valid)],
    ['пропущено', (s) => (s.valid ? `${s.missed} (${show((100 * s.missed) / s.valid, 1)}%)` : '')],
    ['лишних', (s) => String(s.extra)],
    ['двойных', (s) => String(s.double)],
    ['брошено из-за пропажи', (s) => (s.unsure ? `${s.unsureLost}/${s.unsure}` : '')],
    ['ROM средняя', (s) => show(mean(s.rom), 1)],
    ['ROM p95 модуля', (s) => show(at(s.rom.map(Math.abs), 0.95), 1)],
    ['задержка p50, мс', (s) => show(at(s.delay, 0.5))],
    ['p95, мс', (s) => show(at(s.delay, 0.95))],
    ['зря подсказано', (s) => (s.valid ? String(s.hinted) : '')],
    ['ложных попыток', (s) => String(s.attempts)],
    ['не начал', (s) => (s.notStarted ? String(s.notStarted) : '')],
  ]
  const row = (list: string[]) => console.log(`| ${list.join(' | ')} |`)
  const groups: [string, (d: Done) => boolean][] =
    args.by === 'fps' ? FPS[set].map((f) => [`${f} FPS`, (d) => d.fps === f])
    : args.by === 'kind' ? KINDS.map((k) => [k, (d) => d.kind === k])
    : SCENARIOS.filter((s) => results.some((d) => d.scenario === s.id)).map((s) => [`${s.title} (${s.id})`, (d) => d.scenario === s.id])

  console.log(`Набор ${set}, прогонов ${tasks.length / sources.length} на версию. Клетка: ${sources.join(' → ')}\n`)
  row(['', ...cells.map(([name]) => name)])
  row(['---', ...cells.map(() => '---')])
  for (const [title, mine] of [...groups, ['Всего', () => true] as (typeof groups)[number]]) {
    const scores = sources.map((_, v) => sum(results.filter((d) => d.version === v && mine(d))))
    row([title, ...cells.map(([, cell]) => {
      const list = scores.map(cell)
      return list.every((c) => c === list[0]) ? list[0] : list.join(' → ')
    })])
  }

  if (args.replay) {
    console.log('\nЖивая запись: присед боком 1, ROM эталона 135°. Присед лицом и подъёмы ног не считать\n')
    row(['Точки', 'версия', 'присед: счёт', 'незасчитано', 'ROM', 'сгибание колена: счёт', 'незасчитано'])
    row(['---', '---', '---', '---', '---', '---', '---'])
    const [width, height] = [480, 652]
    for (const [file, from, every] of [['full-VIDEO', 450, 1], ['full-15', 0, 2], ['full-10', 0, 3], ['heavy-IMAGE', 450, 1]] as const) {
      const frames: ([number, number, number][] | null)[] = JSON.parse(readFileSync(join(args.replay, `${file}.json`), 'utf8'))
      for (const src of sources) {
        const engine = await load(src)
        const run = (id: Kind) => {
          const exercise = engine.findExercise(id)
          const [stabilize, count] = [engine.createStabilizer(), engine.createRepCounter(exercise)]
          let state = count(null, 0)
          for (const [i, f] of frames.slice(from).entries()) {
            const time = 1000 + (i * every * 1000) / 30
            const pose = stabilize(f?.map(([x, y, visibility]) => ({ x, y, z: 0, visibility })), width, height, time)
            state = count(engine.measure(pose, exercise, 'right', width, height), time)
          }
          return state
        }
        const [squat, knee] = [run('squat'), run('knee-flexion')]
        row([file, src, squat.reps, squat.missed, squat.bestRom ?? '', knee.reps, knee.missed].map(String))
      }
    }
  }
  console.log(`\n${((performance.now() - started) / 1000).toFixed(1)} с`)
}
