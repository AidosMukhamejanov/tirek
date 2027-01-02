// Экраны: память телефона, даты, размеры, доступность. К вёрстке не привязаны: только то, что видит и нажимает пациент
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe } from 'node:test'
import { EXERCISES } from '../../src/cv/exercises.ts'
import { PHRASES } from '../../src/phrases.ts'
import { cueHasIcon, cueSize } from '../../src/ui/cueSize.ts'
import { collect, measure } from './contrast.js'
import { DAY, scenario, session } from './scenario.mjs'

const ago = (days) => new Date(Date.now() - days * DAY).toISOString()
const MANY = Array.from({ length: 300 }, (_, i) => session({
  id: `s${i}`, exercise_id: ['squat', 'arm-raise', 'knee-flexion'][i % 3], side: i % 2 ? 'left' : 'right', started_at: ago(i * 0.7),
  pain: i % 4 ? i % 11 : null, pain_comment: i % 5 ? null : 'Болело '.repeat(60),
  sets: [{ goal: 10, reps: 10 }, { goal: 10, reps: 10 }, { goal: 10, reps: 8, missed: 2 }], planned_sets: 3,
}))
const stored = (value) => ({ 'tirek.sessions': value })

describe('экраны', { concurrency: true }, () => {
  describe('память телефона', { concurrency: true }, () => {
    scenario('300 записей: список по 10, экран открывается быстро', { search: '?screen=history', storage: stored(MANY) }, async (p) => {
      const rows = `[...document.querySelectorAll('button')].filter((b) => /из 30/.test(b.innerText.trim())).length`
      assert.equal(await p.js(rows), 10)
      await p.tap('Показать ещё')
      await p.waitFor(`${rows} === 20`)
      // Из записи возвращаемся к той же строке
      await p.js(`[...document.querySelectorAll('button')].filter((b) => /из 30/.test(b.innerText.trim()))[18].click()`)
      await p.sees('Удалить тренировку')
      await p.back()
      await p.sleep(400)
      assert.equal(await p.js(rows), 20)
      assert.ok(await p.js('scrollY') > 600, 'список не отмотался к началу')
      await p.tap('Главная')
      await p.sees('За 7 дней')
      // Лучший из трёх: занятая машина может только замедлить
      const times = []
      for (let i = 0; i < 3; i++) {
        await p.open('?')
        await p.sleep(900)
        times.push(await p.js(`new Promise((done) => { const t = performance.now(); [...document.querySelectorAll('nav a')][2].click(); requestAnimationFrame(() => setTimeout(() => done(performance.now() - t))) })`))
      }
      assert.ok(Math.min(...times) < 500, `история открылась за ${times.map(Math.round)} мс`)
    })

    for (const [name, raw] of [['не JSON', '{битые'], ['не список', '{"x":1}']]) {
      scenario(`повреждённая память (${name}): данные целы, есть выход`, { search: '?exercise=squat&reps=1', storage: stored(raw) }, async (p) => {
        await p.tap('Начать')
        await p.workout(1)
        await p.rep()
        await p.tap('Итоги')
        await p.sees('Прошлые записи на этом телефоне повреждены')
        assert.equal(await p.has('Записать ещё раз'), false, 'повтор тут не поможет')
        assert.equal(await p.js(`localStorage.getItem('tirek.sessions')`), raw)
        await p.tap('Выйти без записи')
        await p.tap('Выйти без записи') // ответ на вопрос
        await p.tap('История')
        await p.tap('Удалить повреждённые записи')
        await p.tap('Удалить')
        await p.sees('История удалена')
        await p.sees('Здесь появятся ваши тренировки')
      })
    }

    scenario('часть записей повреждена: целые видны, чужие остаются', { search: '?screen=history', storage: stored([null, { id: 1 }, session({ id: 'ok' }), session({ id: 'bad', sets: [] })]) }, async (p) => {
      await p.sees('Не удалось прочитать записей: 3')
      await p.tap('Приседание')
      await p.tap('Удалить тренировку')
      await p.tap('Удалить')
      await p.sees('Тренировка удалена')
      assert.equal((await p.stored()).length, 3)
    })

    scenario('память закрыта: знакомство, тренировка и итоги работают, о записи сказано честно', { closed: true, onboarded: false, search: '?exercise=squat&reps=1', expect: /SecurityError|закрыта/ }, async (p) => {
      await p.tap('Пропустить')
      await p.tap('Понятно')
      await p.tap('Начать')
      await p.workout(1)
      await p.rep()
      await p.tap('Итоги')
      await p.sees('Браузер не разрешил запись')
      await p.tap('Выйти без записи')
      await p.tap('Выйти без записи') // ответ на вопрос
      await p.sees('Браузер не разрешает хранить записи')
    })

    scenario('память закрыта на Android: тренировка идёт', { closed: true, phone: 'android', search: '?exercise=squat&reps=1&lang=ru', expect: /SecurityError|закрыта|GPU не запустился/, onboarded: false }, async (p) => {
      await p.tap('Пропустить')
      await p.tap('Понятно')
      await p.tap('Начать')
      await p.workout(1)
    })

    scenario('память полна: сказали, старое цело, повтор после освобождения проходит', { search: '?exercise=squat&reps=1', storage: stored([session({ id: 'old' })]), expect: /полна|Quota/ }, async (p) => {
      await p.js('__t.full = true')
      await p.tap('Начать')
      await p.workout(1)
      await p.rep()
      await p.tap('Итоги')
      await p.sees('Не записано')
      assert.deepEqual((await p.stored()).map((s) => s.id), ['old'])
      await p.tap('7')
      await p.js('__t.full = false')
      await p.tap('Записать ещё раз')
      await p.sees('Сохранено на этом телефоне')
      assert.deepEqual((await p.stored()).map((s) => s.pain), [null, 7])
    })

    scenario('боль и комментарий не теряются, если свернуть браузер на итогах', { search: '?exercise=squat&reps=1' }, async (p) => {
      await p.tap('Начать')
      await p.workout(1)
      await p.rep()
      await p.tap('Итоги')
      await p.tap('8')
      await p.tap('Добавить комментарий')
      await p.type('Комментарий', 'сильно')
      await p.sleep(200)
      await p.js('__t.show(false)') // pagehide не приходит: система закроет вкладку молча
      assert.deepEqual((await p.stored()).map((s) => [s.pain, s.pain_comment]), [[8, 'сильно']])
    })

    scenario('боль и комментарий не теряются, если сразу уйти', { search: '?exercise=squat&reps=1' }, async (p) => {
      await p.tap('Начать')
      await p.workout(1)
      await p.rep()
      await p.tap('Итоги')
      await p.tap('8')
      await p.sees('При острой боли немедленно прекратите')
      await p.tap('Добавить комментарий')
      await p.type('Комментарий', 'сильно')
      await p.reload()
      assert.deepEqual((await p.stored()).map((s) => [s.pain, s.pain_comment]), [[8, 'сильно']])
    })
  })

  describe('даты', { concurrency: true }, () => {
    scenario('тренировка через полночь: день начала, время не отрицательное', { search: '?exercise=squat&reps=2', timezone: 'Asia/Almaty' }, async (p) => {
      // До местной полуночи остаётся минута
      await p.js(`(() => { const m = new Date(); m.setHours(23, 59, 0, 0); __t.skew += m - Date.now() })()`)
      const day = await p.js('new Date().getDate()')
      await p.tap('Начать')
      await p.workout(2)
      await p.rep()
      await p.js('__t.skew += 70_000') // полночь прошла посреди подхода
      await p.rep()
      await p.tap('Итоги')
      const [s] = await p.stored()
      assert.ok(Date.parse(s.ended_at) > Date.parse(s.started_at) && s.duration_ms < 15_000, JSON.stringify(s))
      assert.equal(await p.js(`new Date('${s.started_at}').getDate()`), day)
      await p.tap('Готово')
      await p.tap('История')
      assert.equal((await p.text()).includes('Сегодня'), false, 'вчерашняя не «Сегодня»')
      await p.sees('1 день за последние 4 недели')
    })

    for (const timezone of ['Pacific/Auckland', 'America/Los_Angeles', 'Asia/Almaty']) {
      scenario(`другой пояс (${timezone}): дата местная, записи целы`, { search: '?screen=history', timezone, storage: stored([session({ id: 'a', started_at: '2026-01-31T20:30:00.000Z' })]) }, async (p) => {
        const at = new Date('2026-01-31T20:30:00.000Z')
        const local = new Intl.DateTimeFormat('ru', { timeZone: timezone, day: 'numeric', month: 'long' }).format(at)
        await p.sees(local)
      })
    }

    scenario('часы перевели на день назад посреди отдыха: отдых не встал, запись цела', { search: '?exercise=squat&reps=1&sets=2&rest=30' }, async (p) => {
      await p.tap('Начать')
      await p.workout(1)
      await p.rep()
      await p.sees('Дальше подход 2 из 2')
      const left = `document.querySelector('[role=timer]').innerText`
      const before = await p.js(left)
      await p.js(`__t.skew -= ${DAY}`)
      await p.sleep(2200)
      assert.notEqual(await p.js(left), before)
      await p.tap('Завершить')
      await p.tap('Завершить') // ответ на вопрос
      await p.sees('Итоги')
      const [s] = await p.stored()
      assert.ok(Date.parse(s.ended_at) >= Date.parse(s.started_at))
    })
  })

  // --- Каждый экран на каждом размере ---
  const list = [session({ id: 'one', pain: 7, pain_comment: 'Немного тянуло', planned_sets: 3, status: 'stopped', sets: [{ goal: 10, reps: 10 }, { goal: 10, reps: 4, missed: 1 }] }), ...MANY.slice(1, 9)]
  const SCREENS = { главная: '', список: 'screen=exercises', история: 'screen=history', профиль: 'screen=profile', настройки: 'screen=settings', запись: 'screen=session&id=one', подготовка: 'exercise=knee-flexion&sets=3', 'сторона не выбрана': 'exercise=arm-raise&side=ask&sets=3', ошибка: 'exercise=plank', знакомство: 'screen=onboarding' }
  const SIZES = [[320, 454], [360, 700], [375, 660], [390, 844], [812, 290], [768, 1024]]
  const PROBE = readFileSync(new URL('./probe.js', import.meta.url), 'utf8')
  // Слова, которые есть только в русском словаре
  const wordsOf = (T) => new Set(JSON.stringify(T, (_, v) => (typeof v === 'function' ? [1, 2, 5].map((n) => v(n, 3)) : v)).toLowerCase().match(/[а-яёәғқңөұүһі]{3,}/g))
  const kazakh = wordsOf(PHRASES.kk)
  const russian = [...wordsOf(PHRASES.ru)].filter((word) => !kazakh.has(word))

  // Главная кнопка целиком на экране без прокрутки, и её ничто не закрывает
  const onScreen = (selector) => `(() => {
    const e = document.querySelector(${JSON.stringify(selector)})
    if (!e) return 'нет на экране'
    const r = e.getBoundingClientRect()
    const free = [r.top + 2, r.bottom - 2].every((y) => e.contains(document.elementFromPoint(r.x + r.width / 2, y)))
    return r.top >= 0 && r.bottom <= innerHeight && free ? '' : [r.top, r.bottom, innerHeight, free ? '' : 'закрыта'].join(' ')
  })()`
  const FOOT = '.ui-foot > .ui-btn--main'
  const ALL_SIZES = [...SIZES, [320, 568], [390, 740], [812, 375]]

  for (const lang of ['ru', 'kk']) {
    scenario(`${lang}: «Начать» видно без прокрутки, от 568 px и предупреждение над ней`, {}, async (p) => {
      const found = []
      for (const query of ['exercise=squat&side=right&sets=3', 'exercise=arm-raise&side=ask']) {
        await p.open(`?lang=${lang}&${query}`)
        for (const [width, height] of ALL_SIZES) {
          await p.size(width, height)
          await p.js('scrollTo(0, 0)')
          await p.sleep(350) // лист приехал
          const problems = [await p.js(onScreen(FOOT)), height >= 568 || width > height ? await p.js(onScreen('.ui-sheet > .ui-note')) : '']
          if (problems.some(Boolean)) found.push(`${query} ${width}×${height}: ${problems}`)
        }
      }
      assert.deepEqual(found, [])
    })

    scenario(`${lang}: шесть размеров, ничего не обрезано, кнопки от 48 px, у всех есть имя`, { storage: stored(list) }, async (p) => {
      const found = []
      for (const [name, query] of Object.entries(SCREENS)) {
        await p.open(`?lang=${lang}&${query}`)
        for (const [width, height] of SIZES) {
          await p.size(width, height)
          await p.sleep(60)
          for (const problem of await p.js(`${PROBE}(${JSON.stringify(lang === 'kk' ? russian : [])})`)) found.push(`${name} ${width}×${height}: ${problem}`)
        }
      }
      assert.deepEqual(found, [])
    })

    scenario(`${lang}: тренировка, пауза, отдых и итоги на шести размерах`, { search: `?exercise=squat&reps=2&sets=2&lang=${lang}`, limit: 58, who: 'none' }, async (p) => {
      const T = PHRASES[lang]
      const found = []
      const look = async (name) => {
        for (const [width, height] of SIZES) {
          await p.size(width, height)
          await p.sleep(60)
          for (const problem of await p.js(`${PROBE}(${JSON.stringify(lang === 'kk' ? russian : [])})`)) found.push(`${name} ${width}×${height}: ${problem}`)
        }
        await p.size(375, 660)
      }
      await p.tap(T.start)
      await p.sees(T.say['no-body'])
      await look('калибровка')
      await p.js(`__t.who.id = 'squat'`)
      await p.waitFor(`!!document.querySelector('.live .ui-ring')`, 20_000)
      await look('подход')
      await p.sleep(400)
      await p.rep()
      await p.tap(T.pause)
      await look('пауза')
      await p.tap(T.resume)
      await p.sleep(900)
      await p.rep()
      await p.sees(T.nextSet(2, 2))
      await look('отдых')
      await p.back()
      await look('вопрос')
      await p.tap(T.finishWorkout)
      await p.sees(T.pain)
      await look('итоги')
      for (const [width, height] of ALL_SIZES) {
        await p.size(width, height)
        await p.js('scrollTo(0, 0)')
        await p.sleep(60)
        const problem = await p.js(onScreen(FOOT))
        if (problem) found.push(`«Готово» ${width}×${height}: ${problem}`)
      }
      assert.deepEqual(found, [])
    })
  }

  for (const reducedMotion of [false, true]) {
    scenario(`сильная боль: предупреждение само встаёт над кнопкой${reducedMotion ? ', без движения' : ''}`, { search: '?exercise=squat&reps=1', reducedMotion }, async (p) => {
      await p.tap('Начать')
      await p.workout(1)
      await p.rep()
      await p.tap('Итоги')
      const score = (n) => p.js(`[...document.querySelectorAll('.ui-pain button')].find((b) => b.textContent === '${n}').click()`)
      await p.waitFor('!__t.guarded()')
      for (const [width, height] of [[320, 568], [320, 454], [812, 375]]) {
        await p.size(width, height)
        await p.js('scrollTo(0, 0)')
        await score(8)
        await p.sleep(reducedMotion ? 60 : 900)
        assert.equal(await p.js(onScreen('.ui-note--warn')), '', `${width}×${height}`)
        const y = await p.js('scrollY')
        await score(9) // предупреждение уже на экране: второй раз не двигаем
        await p.sleep(reducedMotion ? 60 : 500)
        assert.equal(await p.js('scrollY'), y)
        await score(9) // снять ответ
      }
    })
  }

  scenario('клавиатура: поле и «Готово» не закрывают друг друга, комментарий записан', { search: '?exercise=squat&reps=1', width: 320, height: 568 }, async (p) => {
    await p.tap('Начать')
    await p.workout(1)
    await p.rep()
    await p.tap('Итоги')
    await p.tap('Добавить комментарий')
    await p.size(320, 300) // клавиатура съела низ
    await p.js(`document.querySelector('#comment').scrollIntoView({ block: 'nearest' })`)
    await p.type('Комментарий', 'тянуло')
    assert.equal(await p.js(onScreen('#comment')), '')
    await p.tap('Готово') // одно нажатие прямо из поля
    await p.sees('К тренировке')
    assert.deepEqual((await p.stored()).map((s) => s.pain_comment), ['тянуло'])
    await p.size(320, 568)
    await p.tap('Профиль')
    await p.tap('Имя')
    await p.size(320, 300)
    await p.js(`document.querySelector('#name').scrollIntoView({ block: 'nearest' })`)
    assert.equal(await p.js(onScreen('#name')), '')
  })

  scenario('подсказка: каждая фраза в две строки, не вылезает, полоса одной высоты', { search: '?exercise=squat', who: 'none' }, async (p) => {
    await p.tap('Начать')
    await p.sees('Встаньте в кадр')
    const keys = ['hold', 'workout-done', 'pause', 'no-body', 'too-close', 'cut-off', 'not-side', 'not-front', 'wrong-side', 'slower', 'too-long', ...EXERCISES.flatMap((e) => [...Object.values(e.cues), ...e.formRules.map((r) => r.cue)])]
    const found = []
    for (const width of [320, 360, 375, 390]) {
      await p.size(width, 660)
      const usual = await p.js(`document.querySelector('.ui-cue').getBoundingClientRect().height`)
      for (const lang of ['ru', 'kk']) {
        for (const key of new Set(keys)) {
          const text = PHRASES[lang].say[key]
          assert.ok(text, `${lang} ${key}`)
          // Та же разметка, что в Cue.tsx, на месте настоящей полосы
          const [lines, over, height] = await p.js(`document.fonts.load('900 30px Geologica', ${JSON.stringify(text)}).then(() => {
            const cue = document.querySelector('.ui-cue'), span = cue.querySelector('span')
            cue.className = ${JSON.stringify(`ui-cue ui-cue--warn ${cueSize(text) && `ui-cue--${cueSize(text)}`}`)}
            cue.lang = '${lang}'
            cue.querySelector('svg').style.display = ${cueHasIcon(text)} ? '' : 'none'
            span.textContent = ${JSON.stringify(text)}
            const box = cue.getBoundingClientRect(), range = document.createRange()
            range.selectNodeContents(span)
            const rects = [...range.getClientRects()]
            return [new Set(rects.map((r) => Math.round(r.top))).size, rects.some((r) => r.left < box.left + 4 || r.right > box.right - 4) || span.getBoundingClientRect().height > box.height, box.height]
          })`)
          if (lines > 2 || over || height !== usual) found.push(`${lang} ${width} «${text}»: строк ${lines}, вылезла ${over}, высота ${height}`)
        }
      }
    }
    assert.deepEqual(found, [])
  })

  // Отсчёт идёт секунды, поэтому размер на страницу один
  for (const [width, height, least] of [[390, 740, 475], [375, 660, 404], [320, 568, 346]]) {
    scenario(`видео ${width}×${height}: не меньше ${least} и одно от калибровки до паузы`, { search: '?exercise=squat&reps=2&sets=2', who: 'none', width, height }, async (p) => {
      const box = () => p.js(`(() => { const r = document.querySelector('.video').getBoundingClientRect(); return [r.top, r.height] })()`)
      await p.tap('Начать')
      await p.sees('Встаньте в кадр')
      const first = await box()
      assert.ok(Math.round(first[1]) >= least, `${first}`)
      await p.js(`__t.who.id = 'squat'`)
      await p.waitFor(`!!document.querySelector('.three')`)
      assert.deepEqual(await box(), first, 'отсчёт')
      await p.workout(2)
      assert.deepEqual(await box(), first, 'подход')
      await p.js('__t.rep(1500, 0.7)')
      await p.sees('Ниже')
      assert.deepEqual(await box(), first, 'подсказка')
      await p.tap('Пауза')
      await p.sees('Продолжить')
      assert.deepEqual(await box(), first, 'пауза')
    })
  }

  scenario('шрифт: предзагружен, каждый файл скачан один раз', {}, async (p) => {
    await p.js('document.fonts.ready.then(() => 0)')
    await p.sleep(300)
    const fonts = p.requests.filter((url) => url.endsWith('.woff2')).map((url) => url.split('/').at(-1))
    assert.deepEqual(fonts.map((name) => name.slice(0, -'-12345678.woff2'.length)).toSorted(), ['geologica-cyrillic', 'geologica-latin'])
    const preloaded = await p.js(`[...document.querySelectorAll('link[rel=preload]')].map((l) => l.href.split('/').at(-1))`)
    assert.deepEqual(preloaded.toSorted(), fonts.toSorted())
  })

  // Видео под текстом на тренировке тут поддельное, поэтому экраны без камеры
  scenario('контраст: обычный текст 4,5, крупный 3', { storage: stored(list) }, async (p) => {
    const found = []
    const check = async (name) => {
      const items = await p.js(collect)
      await p.sleep(80)
      const { data } = await p.call('Page.captureScreenshot', { format: 'png' })
      assert.ok(items.length > 3, name)
      found.push(...(await p.js(measure(data, items))).map((problem) => `${name}: ${problem}`))
    }
    for (const [name, query] of Object.entries(SCREENS)) {
      await p.open(`?${query}`)
      await p.size(375, 1500) // весь экран сразу, без прокрутки
      await p.sleep(400)
      await check(name)
    }
    await p.open('?screen=settings')
    await p.size(375, 660)
    await p.tap('Удалить всю историю')
    await p.sees('Удалить всю историю?')
    await p.sleep(400)
    await check('вопрос')
    assert.deepEqual(found, [])
  })

  scenario('клавиатура: фокус виден, диалог держит его и возвращает, Esc закрывает без действия', { search: '?screen=settings', storage: stored(list) }, async (p) => {
    assert.equal(await p.js('document.activeElement.tagName'), 'H1', 'новый экран читается с заголовка')
    await p.key('Tab')
    const outline = await p.js(`(() => { const s = getComputedStyle(document.activeElement); return [document.activeElement.tagName, parseFloat(s.outlineWidth), s.outlineStyle] })()`)
    assert.ok(['BUTTON', 'A'].includes(outline[0]) && outline[1] >= 2 && outline[2] !== 'none', `${outline}`)
    await p.tap('Удалить всю историю')
    await p.sees('Удалить всю историю?')
    assert.equal(await p.js('document.activeElement.innerText.trim()'), 'Не удалять', 'фокус на безопасной кнопке')
    for (let i = 0; i < 5; i++) {
      await p.key('Tab')
      assert.equal(await p.js(`document.activeElement === document.body || !!document.activeElement.closest('dialog')`), true)
    }
    await p.key('Escape')
    await p.waitFor(`!document.querySelector('dialog[open]')`)
    assert.equal((await p.stored()).length, list.length)
    assert.equal(await p.js(`document.activeElement.closest('button')?.innerText.trim() ?? document.activeElement.tagName`), 'Удалить всю историю', 'фокус вернулся на кнопку')
  })

  scenario('вопрос открыт: страница под ним не прокручивается, место не теряется', { search: '?screen=history', storage: stored(MANY) }, async (p) => {
    const wheel = async (deltaY) => {
      await p.call('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 180, y: 60, deltaX: 0, deltaY })
      await p.sleep(300)
      return p.js('scrollY')
    }
    await p.open('?screen=session&id=s0')
    await p.waitFor('!__t.guarded()')
    const before = await wheel(200)
    assert.ok(before > 0, 'без вопроса страница прокручивается')
    await p.js(`[...document.querySelectorAll('button')].find((b) => b.textContent === 'Удалить тренировку').click()`)
    await p.sees('Удалить тренировку?')
    assert.equal(await wheel(200), before)
    await p.key('Escape')
    await p.waitFor(`!document.querySelector('dialog[open]')`)
    assert.ok((await wheel(-100)) < before)
  })

  scenario('ошибка на телефоне лёжа: обе кнопки видны без прокрутки', { search: '?exercise=squat', camera: ['NotAllowedError'] }, async (p) => {
    await p.size(812, 375)
    await p.tap('Начать')
    await p.sees('Нет доступа к камере')
    const bottoms = await p.js(`[...document.querySelectorAll('button')].map((b) => b.getBoundingClientRect().bottom)`)
    assert.ok(bottoms.length === 2 && bottoms.every((y) => y > 0 && y <= 375), `${bottoms}`)
  })

  scenario('чтение с экрана: счёт и подсказка в живой области, заголовок есть всегда', { search: '?exercise=squat&reps=2' }, async (p) => {
    await p.tap('Начать')
    const live = `document.querySelector('[aria-live=polite]')?.textContent`
    await p.waitFor(`${live} === 'Стойте так'`)
    await p.waitFor(`${live}?.startsWith('0 из 2')`, 20_000)
    await p.rep()
    await p.waitFor(`${live}?.startsWith('1 из 2')`)
    assert.equal(await p.js(`document.querySelectorAll('h1').length`), 1)
    await p.tap('Пауза')
    await p.waitFor(`${live} === '1 из 2. Пауза'`)
    assert.equal(await p.js('document.activeElement.innerText.trim()'), 'Продолжить', 'фокус остался на той же кнопке')
  })

  scenario('уменьшенное движение: анимаций нет', { reducedMotion: true, storage: stored(list) }, async (p) => {
    for (const query of ['', '?screen=onboarding', '?screen=session&id=one']) {
      await p.open(query)
      await p.sleep(200)
      const running = await p.js(`document.getAnimations().filter((a) => a.playState === 'running').map((a) => a.animationName ?? a.transitionProperty)`)
      assert.deepEqual(running, [], query)
    }
  })

  scenario('масштаб страницы 200%: всё нажимается, вбок не уезжает', { storage: stored(list) }, async (p) => {
    const found = []
    for (const [name, query] of Object.entries(SCREENS)) {
      await p.open(`?${query}`)
      await p.size(188, 330) // так видит страницу телефон 375×660, увеличенный вдвое
      await p.sleep(100)
      for (const problem of await p.js(`${PROBE}([], 2)`)) found.push(`${name}: ${problem}`)
    }
    assert.deepEqual(found, [])
  })
})
