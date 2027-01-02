// Весь набор замеров по очереди, никогда одновременно. Примерно 20 минут:
// node tools/perf/all.mjs <папка проекта> <метка> [прогонов=3] [маска ядер]
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const [root, label, runs = '3', cores] = process.argv.slice(2)
if (!label) throw new Error('нужны папка проекта и метка')
const NOISY = 65 // наше, % занятости машины: стенд сам берёт 30–50
const PLAN = [
  ['work', '1'], ['work', '4'], ['work', '6'], ['work', '1', 'delegate=gpu'], ['work', '4', 'delegate=gpu'],
  ['memory', '1'], ['rest', '1'], ['cold', '1'], ['cold', '4'],
]
const file = path.join(import.meta.dirname, 'results', `${label}.jsonl`)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const ticks = () => os.cpus().reduce(([all, idle], c) => [all + Object.values(c.times).reduce((a, b) => a + b), idle + c.times.idle], [0, 0])
async function busy() {
  const a = ticks()
  await sleep(3000)
  const b = ticks()
  return 100 - ((b[1] - a[1]) / (b[0] - a[0])) * 100
}
const run = (args) => spawnSync(process.execPath, [path.join(import.meta.dirname, 'run.mjs'), root, '--label', label, ...(cores ? ['--cores', cores] : []), ...args], { encoding: 'utf8' })

run(['--scene', 'size'])
run(['--scene', 'cold']) // прогрев: модель и WASM попадают в кэш
run(['--scene', 'work', '--query', 'delegate=gpu', '--seconds', '1']) // шейдеры GPU тоже
fs.writeFileSync(file, fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.includes('"scene":"size"')).join('\n') + '\n')

for (let n = 1; n <= Number(runs); n++) {
  for (const [scene, cpu, query = ''] of PLAN) {
    for (let attempt = 1; attempt <= 4; attempt++) {
      for (let i = 0; i < 20 && (await busy()) > 40; i++); // ждём тишины, но не дольше минуты
      const done = run(['--scene', scene, '--cpu', cpu, '--query', query, ...(query ? ['--seconds', '10'] : [])])
      const lines = done.status === 0 ? fs.readFileSync(file, 'utf8').trim().split('\n') : []
      const last = lines.length ? JSON.parse(lines.at(-1)) : null
      const load = (last?.work ?? last?.rest)?.machineBusyPct
      const ok = last && !(load > NOISY)
      console.log(`${n} ${scene} x${cpu} ${query} → ${ok ? 'ok' : last ? `шум ${load}%` : done.stderr.slice(0, 300)}`)
      if (ok) break
      // Шумный прогон не выбрасываем молча: он уходит в соседний файл
      if (last) {
        fs.appendFileSync(file.replace('.jsonl', '.noisy.jsonl'), lines.at(-1) + '\n')
        fs.writeFileSync(file, lines.slice(0, -1).join('\n') + '\n')
      }
    }
  }
}
