import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { BodyCheck } from '../src/cv/checkBody.ts'
import { EXERCISES } from '../src/cv/exercises.ts'
import type { PoseError } from '../src/cv/usePose.ts'
import { PHRASES } from '../src/phrases.ts'
import { numberFiles } from '../src/speech.ts'

// Ключи движка это строки, tsc пропущенный перевод не заметит
const counter = readFileSync(new URL('../src/cv/repCounter.ts', import.meta.url), 'utf8')
const COUNTER = [...counter.matchAll(/^const TOO_\w+ = '(.+)'/gm)].map((m) => m[1])
const BODY = Object.keys({
  'no-body': 1, 'too-close': 1, 'cut-off': 1, 'not-side': 1, 'not-front': 1, 'wrong-side': 1, ok: 1,
} satisfies Record<BodyCheck, 1>).map((key) => (key === 'ok' ? 'hold' : key))
const ERRORS = Object.keys({
  'camera-off': 1, 'camera-denied': 1, 'camera-missing': 1, 'camera-busy': 1,
  'camera-no-picture': 1, 'camera-failed': 1, 'gpu-off': 1, 'analysis-stopped': 1,
} satisfies Record<PoseError, 1>)

test('словарь: все ключи движка есть на обоих языках', () => {
  assert.equal(COUNTER.length, 2)
  const keys = [...COUNTER, ...BODY, ...EXERCISES.flatMap((e) => [e.name, e.cues.short, e.cues.rest, ...e.formRules.map((r) => r.cue)])]
  for (const [lang, T] of Object.entries(PHRASES)) {
    for (const key of keys) assert.ok(T.say[key as keyof typeof T.say], `${lang}: нет фразы ${key}`)
    for (const key of ERRORS) assert.ok(T.errors[key as PoseError], `${lang}: нет ошибки ${key}`)
  }
})

// Угол это порог счёта, а не назначение врача
test('словарь: порог нигде не назван целью', () => {
  for (const [lang, T] of Object.entries(PHRASES)) {
    const words = JSON.stringify(T, (_, v) => (typeof v === 'function' ? v(1, 2) : v))
    assert.doesNotMatch(words, /цел(ь|и|ью|ей|ям|ями|ях|ев[а-яё]+)(?![а-яё])|мақсат/i, lang)
  }
})

// Голос не в git, пока его не утвердили: в чистой копии проверять нечего
const noVoice = !existsSync(new URL('../public/audio/ru', import.meta.url))
test('голос: у каждой фразы и числа есть русский файл', { skip: noVoice }, () => {
  const numbers = Array.from({ length: 50 }, (_, i) => numberFiles(i + 1)).flat()
  for (const key of [...Object.keys(PHRASES.ru.say), ...numbers]) {
    assert.ok(existsSync(new URL(`../public/audio/ru/${key}.mp3`, import.meta.url)), key)
  }
})
