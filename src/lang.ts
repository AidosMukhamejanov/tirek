import { createContext, useContext } from 'react'
import { PHRASES, type Lang } from './phrases.ts'

const LANG_KEY = 'tirek.lang'
const SOUND_KEY = 'tirek.sound'
const ONBOARDED_KEY = 'tirek.onboarded'
const NAME_KEY = 'tirek.name'

export const LangContext = createContext<{ lang: Lang; setLang: (lang: Lang) => void }>({ lang: 'ru', setLang: () => {} })

export function useLang() {
  const { lang, setLang } = useContext(LangContext)
  return { lang, setLang, T: PHRASES[lang] }
}

// Память браузера может быть закрыта: тогда выбор живёт до перезагрузки
function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch { /* см. выше */ }
}

// Ссылка важнее сохранённого выбора
export function readLang(): Lang {
  const lang = new URLSearchParams(location.search).get('lang') ?? read(LANG_KEY)
  return lang === 'kk' ? 'kk' : 'ru'
}
export function saveLang(lang: Lang) {
  write(LANG_KEY, lang)
  // Иначе перезагрузка вернёт язык из ссылки
  const params = new URLSearchParams(location.search)
  params.set('lang', lang)
  history.replaceState(history.state, '', `?${params}`)
}

export const readSound = () => read(SOUND_KEY) !== 'off'
export const saveSound = (on: boolean) => write(SOUND_KEY, on ? 'on' : 'off')

// Память закрыта: знакомство покажем при каждом открытии, дисклеймер важнее
export const readOnboarded = () => read(ONBOARDED_KEY) !== null
export const saveOnboarded = () => write(ONBOARDED_KEY, '1')

// Имя вводит сам пациент, наружу оно не уходит. Чужой длинный текст в памяти главную не сломает
export const MAX_NAME = 40
export const readName = () => (read(NAME_KEY) ?? '').trim().slice(0, MAX_NAME)
export const saveName = (name: string) => write(NAME_KEY, name.trim())
