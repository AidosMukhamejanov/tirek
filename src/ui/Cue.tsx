import { cueHasIcon, cueSize } from './cueSize'
import Icon, { type IconName } from './icons'

// Полоса подсказки: заметна боковым зрением. То же самое вслух говорит живая область PoseCam
export default function Cue({ text, tone, icon }: { text: string; tone: 'go' | 'warn' | 'quiet'; icon?: IconName }) {
  const size = tone === 'quiet' ? '' : cueSize(text)
  return (
    <div className={`ui-cue ui-cue--${tone}${size && ` ui-cue--${size}`}`} aria-hidden>
      {icon && cueHasIcon(text) && <Icon name={icon} />}<span>{text}</span>
    </div>
  )
}
