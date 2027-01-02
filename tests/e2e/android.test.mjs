// Ветки кода для Android, имитация в Chrome. На телефоне это не проверено
import assert from 'node:assert/strict'
import { describe } from 'node:test'
import { failures, goesOn, toRep, WORK } from './devices.mjs'
import { scenario } from './scenario.mjs'

describe('Android, имитация', { concurrency: true }, () => {
  failures('android')

  scenario('android: видеокарту отобрали посреди подхода, счёт продолжился на процессоре', { search: WORK, phone: 'android', expect: /модель сломалась/ }, async (p) => {
    await toRep(p)
    assert.deepEqual(await p.js('__t.models.map((m) => m.delegate)'), ['GPU'])
    await p.js(`__t.broken = 'GPU'`)
    await goesOn(p, 6000)
    assert.deepEqual(await p.js('__t.models.map((m) => [m.delegate, m.open])'), [['GPU', false], ['CPU', true]])
  })

  scenario('android: событие потери от старого холста опоздало, новую модель не трогаем', { search: WORK, phone: 'android', expect: /модель сломалась/ }, async (p) => {
    await toRep(p)
    await p.js(`{ window.old = __t.gpuCanvas; __t.broken = 'GPU' }`)
    await p.waitFor(`__t.model?.delegate === 'CPU' && performance.now() - __t.detects.at(-1) < 100`)
    await p.js(`old.dispatchEvent(new Event('webglcontextlost'))`)
    await p.sleep(1000)
    assert.deepEqual(await p.js('__t.models.map((m) => [m.delegate, m.open])'), [['GPU', false], ['CPU', true]])
  })

  scenario('android: видеокарта видит чушь, сразу процессор', { search: WORK, phone: 'android', badGpu: true }, async (p) => {
    await toRep(p)
    assert.deepEqual(await p.js('__t.models.map((m) => [m.delegate, m.open])'), [['GPU', false], ['CPU', true]])
  })

  scenario('модель сломалась совсем: итоги доступны, камера закрыта', { search: WORK, expect: /модель сломалась/ }, async (p) => {
    await toRep(p)
    await p.js(`__t.broken = 'all'`)
    await p.sees('Анализ видео остановился')
    assert.deepEqual(await p.js('[__t.live(), __t.open()]'), [0, 0])
    await p.tap('Итоги')
    await p.sees('Самый большой угол')
  })

  scenario('сеть пропала после «Начать»: тренировка и запись работают', { search: '?exercise=squat&reps=1', phone: 'android' }, async (p) => {
    await p.tap('Начать')
    await p.workout(1)
    await p.call('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 })
    await p.rep()
    await p.tap('Итоги')
    await p.tap('0, не болело')
    await p.sees('Сохранено на этом телефоне')
    assert.deepEqual((await p.stored()).map((s) => s.pain), [0])
  })

  scenario('наружу уходят только запросы модели', { search: '?exercise=squat&reps=1' }, async (p) => {
    await p.tap('Начать')
    await p.workout(1)
    await p.rep()
    await p.tap('Итоги')
    const hosts = [...new Set(p.requests.map((url) => new URL(url).host))].filter((h) => !h.startsWith('127.'))
    assert.deepEqual(hosts.toSorted(), ['cdn.jsdelivr.net', 'storage.googleapis.com'])
  })
})
