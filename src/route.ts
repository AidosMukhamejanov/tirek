import { searchWithoutExercise } from './setup.ts'

// Экран живёт в адресе: «Назад» браузера и перезагрузка работают сами.
// Тренировка и итоги адреса не имеют: они идут поверх prepare, ссылкой их не открыть
export const TABS = ['home', 'exercises', 'history', 'profile'] as const
const PLACES = [...TABS, 'settings', 'session', 'onboarding'] as const
export type Tab = (typeof TABS)[number]
export type Route = { screen: (typeof PLACES)[number] | 'prepare'; id?: string } // id тренировки, только у session

const SETUP = ['side', 'reps', 'sets', 'rest']

export const isTab = (screen: string): screen is Tab => TABS.includes(screen as Tab)

// Старые ссылки: ?exercise=… открывает подготовку, ?reps=5 без упражнения открывает список
export function parseRoute(search: string): Route {
  const params = new URLSearchParams(search)
  if (params.has('exercise')) return { screen: 'prepare' }
  const screen = PLACES.find((s) => s === params.get('screen'))
  if (screen === 'session') return { screen, id: params.get('id') ?? '' }
  return { screen: screen ?? (SETUP.some((key) => params.has(key)) ? 'exercises' : 'home') }
}

// Остальные параметры (?lang, ?model, ?debug) не трогаем. Для prepare упражнение добавит setupToSearch
export function routeToSearch(search: string, { screen, id }: Route): string {
  const params = new URLSearchParams(searchWithoutExercise(search))
  params.delete('screen')
  params.delete('id')
  if (screen !== 'exercises') for (const key of SETUP) params.delete(key)
  if (screen !== 'home' && screen !== 'prepare') params.set('screen', screen)
  if (id) params.set('id', id)
  return String(params) && `?${params}`
}
