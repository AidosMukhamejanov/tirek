// Ветки кода для iPhone, имитация в Chrome. На телефоне это не проверено
import assert from 'node:assert/strict'
import { describe } from 'node:test'
import { failures, goesOn, toRep, WORK } from './devices.mjs'
import { scenario } from './scenario.mjs'

describe('iPhone, имитация', { concurrency: true }, () => {
  failures('iphone')

  scenario('iphone: видеокарту не берём', { search: WORK, phone: 'iphone' }, async (p) => {
    await toRep(p)
    assert.deepEqual(await p.js('__t.models.map((m) => m.delegate)'), ['CPU'])
  })

  // На процессоре кадр тоже идёт через WebGL: без холста настоящая модель молча отдаёт пустоту
  scenario('iphone: видеокарту отобрали посреди подхода, счёт продолжился', { search: WORK, phone: 'iphone' }, async (p) => {
    await toRep(p)
    await p.js(`__t.gpuCanvas.dispatchEvent(new Event('webglcontextlost'))`)
    await goesOn(p, 6000)
    assert.deepEqual(await p.js('__t.models.map((m) => [m.delegate, m.open])'), [['CPU', false], ['CPU', true]])
  })
})
