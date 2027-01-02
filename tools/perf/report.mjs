// Сводная таблица: node tools/perf/report.mjs before after
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'

export function quantile(list, p) {
  const s = [...list].sort((a, b) => a - b), at = (s.length - 1) * p, low = Math.floor(at)
  return s[low] + ((s[low + 1] ?? s[low]) - s[low]) * (at - low)
}
assert.equal(quantile([3, 1, 2], 0.5), 2)
assert.equal(quantile([0, 10], 0.05), 0.5)

if (process.argv[1] === import.meta.filename) {
  const labels = process.argv.slice(2)
  const cells = {} // «сцена · замедление · показатель» → метка → значения прогонов
  const flat = (o, prefix = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'number' ? [[prefix + k, v]] : v && typeof v === 'object' && !Array.isArray(v) ? flat(v, `${prefix}${k}.`) : []))
  for (const label of labels) {
    for (const line of fs.readFileSync(path.join(import.meta.dirname, 'results', `${label}.jsonl`), 'utf8').trim().split('\n').map(JSON.parse)) {
      for (const [key, value] of flat(line)) if (key !== 'cpu') ((cells[`${line.scene}${line.query && ` ${line.query}`}${line.read > 1 ? ` через ${line.read} с` : ''} · x${line.cpu} · ${key}`] ??= {})[label] ??= []).push(value)
    }
  }
  console.log(`| Показатель | ${labels.map((l) => `${l}: медиана (от–до), n`).join(' | ')} |\n|---|${labels.map(() => '---|').join('')}`)
  for (const [key, by] of Object.entries(cells)) console.log(`| ${key} | ${labels.map((l) => (by[l] ? `${Math.round(quantile(by[l], 0.5) * 100) / 100} (${Math.min(...by[l])}–${Math.max(...by[l])}), ${by[l].length}` : '–')).join(' | ')} |`)
}
