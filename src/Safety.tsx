import { useLang } from './lang'
import Note from './ui/Note'

// Дисклеймер из ТЗ
export default function Safety() {
  const { T } = useLang()
  return <Note tone="warn"><strong>{T.say.pain}</strong> {T.notMedical}</Note>
}
