// Сбои, общие для iPhone и Android. ИМИТАЦИЯ в Chrome на компьютере: подставные события камеры, звука и видеокарты,
// подменённый User-Agent. Это проверка веток кода. Телефон так не проверить
import assert from 'node:assert/strict'
import { scenario } from './scenario.mjs'

export const WORK = '?exercise=squat&side=right&reps=5&sets=2&rest=30'
const LAYER = `!!document.querySelector('.stopped')`
const track = (what) => `__t.tracks.at(-1).${what}`

// До первого повтора
export async function toRep(p) {
  await p.tap('Начать')
  await p.workout(5)
  await p.rep()
  await p.sees('1 из 5')
}
// Камера снова живая, повтор засчитан, прошлый счёт цел
export async function goesOn(p, ms) {
  await p.waitFor(`!${LAYER} && __t.live() === 1 && performance.now() - __t.detects.at(-1) < 300`, ms)
  await p.sleep(600)
  await p.rep()
  await p.sees('2 из 5')
}

export const failures = (phone) => {
  const it = (name, options, run) => scenario(`${phone}: ${name}`, { search: WORK, phone, ...options }, run)

  it('камеру заглушили на 8 с, вернулась сама', { needsVoice: true }, async (p) => {
    await toRep(p)
    await p.js(track('setMuted(true)'))
    await p.waitFor(LAYER, 9000)
    await p.sees('Камера остановилась')
    await p.sleep(1500)
    await p.js(track('setMuted(false)'))
    await goesOn(p, 3000)
    assert.equal(await p.js('__t.asked.length'), 1, 'новую камеру не просили')
    assert.ok((await p.sounds()).some((s) => s.name === 'camera-stopped'))
  })

  it('камеру заглушили навсегда: открываем новую', {}, async (p) => {
    await toRep(p)
    await p.js(track('setMuted(true)'))
    await p.waitFor(LAYER, 9000)
    await goesOn(p, 15_000)
  })

  it('кадры встали без события', {}, async (p) => {
    await toRep(p)
    await p.js('__t.frozen = true')
    await p.waitFor(LAYER, 9000)
    await goesOn(p, 15_000)
  })

  it('экран заблокировали, камеру завершила система', {}, async (p) => {
    await toRep(p)
    await p.js('__t.show(false)')
    assert.equal((await p.stored())[0].sets[0].reps, 1, 'записано в момент ухода')
    const wakes = await p.js('__t.wakes.at(-1).released = true, __t.wakes.length')
    await p.js(track('end()'))
    await p.sleep(3000)
    assert.equal(await p.js('__t.asked.length'), 1, 'в скрытой вкладке камеру не просим')
    await p.js('__t.show(true)')
    await goesOn(p, 4000)
    assert.equal(await p.js('__t.wakes.length'), wakes + 1, 'экран снова не гаснет')
  })

  it('звонок: звук прерван и возвращается, подход цел', { needsVoice: true }, async (p) => {
    await toRep(p)
    await p.js(`__t.interrupt(); ${track('setMuted(true)')}`)
    await p.sleep(2500)
    await p.js(`__t.callOn = false; ${track('setMuted(false)')}; __t.show(false); __t.show(true)`)
    await p.waitFor(`__t.audio.state === 'running'`, 3000)
    await goesOn(p, 4000)
    await p.sleep(200)
    assert.equal((await p.sounds()).at(-1).name, 'n2', 'число после звонка прозвучало')
  })

  it('поворот посреди подхода', {}, async (p) => {
    await toRep(p)
    await p.size(812, 290)
    await p.js('Object.assign(__t.canvas, { width: 160, height: 120 })')
    await p.sleep(800)
    assert.deepEqual(await p.js(`(() => { const c = document.querySelector('canvas'); return [c.width, c.height] })()`), [160, 120])
    await p.size(375, 660)
    await p.js('Object.assign(__t.canvas, { width: 120, height: 160 })')
    await goesOn(p, 3000)
  })

  it('камера занята на старте два раза', { camera: ['NotReadableError', 'NotReadableError'] }, async (p) => {
    await p.tap('Начать')
    await p.workout(5, 15_000)
  })

  it('камера занята всегда: понятный экран', { camera: Array(9).fill('NotReadableError') }, async (p) => {
    await p.tap('Начать')
    await p.sees('Камера занята', 10_000)
    assert.equal(await p.js('__t.open()'), 0)
    await p.tap('На главную')
    await p.sees('Начните с одного упражнения')
  })

  it('в доступе отказали: не выпрашиваем', { camera: ['NotAllowedError'] }, async (p) => {
    await p.tap('Начать')
    await p.sees('Нет доступа к камере')
    await p.sleep(1500)
    assert.deepEqual(await p.js('[__t.asked.length, __t.open(), __t.live()]'), [1, 0, 0])
  })

  it('доступ отобрали посреди подхода: итоги доступны', {}, async (p) => {
    await toRep(p)
    await p.js(`__t.always = 'NotAllowedError'; ${track('end()')}`)
    await p.sees('Нет доступа к камере')
    await p.sees('Сделано 1 из 5')
    await p.tap('Итоги')
    await p.sees('Самый большой угол')
  })

  it('модель не скачалась: ошибка и «Повторить»', { network: (url) => (url.includes('storage.googleapis') ? 'fail' : 'ok'), expect: /Failed to|ERR_INTERNET|GPU не запустился/ }, async (p) => {
    await p.tap('Начать')
    await p.sees('Не получилось запустить', 10_000)
    assert.deepEqual(await p.js('[__t.live(), __t.open()]'), [0, 0])
    assert.equal(await p.has('Повторить'), true)
  })

  it('экран тренировки не скачался', { network: (url) => (/PoseCam.*js/.test(url) ? 'fail' : 'ok'), expect: /Failed|ERR_INTERNET|dynamically/ }, async (p) => {
    await p.tap('Начать')
    await p.sees('Экран тренировки не загрузился')
    await p.tap('На главную')
    await p.sees('Начните с одного упражнения')
  })

  it('энергосбережение: экран погаснуть не должен, после отказа просим снова', {}, async (p) => {
    await p.js('__t.noWake = true')
    await p.tap('Начать')
    await p.workout(5)
    assert.equal(await p.js('__t.wakes.length'), 0)
    await p.js('__t.noWake = false')
    await p.tap('Пауза')
    await p.waitFor('__t.wakes.length === 1')
    await p.tap('Завершить') // ни повтора: на список
    await p.sees('Выберите упражнение')
    await p.waitFor('__t.wakes.every((w) => w.released)')
  })
}
