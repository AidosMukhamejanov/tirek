import { useLang } from './lang'
import type { Lang } from './phrases'
import Seg from './ui/Seg'

const LANGS: { value: Lang; text: string; lang: Lang }[] = [{ value: 'ru', text: 'Рус', lang: 'ru' }, { value: 'kk', text: 'Қаз', lang: 'kk' }]

export default function LangSwitch() {
  const { lang, setLang } = useLang()
  return <Seg label="Язык / Тіл" items={LANGS} value={lang} onPick={setLang} />
}
