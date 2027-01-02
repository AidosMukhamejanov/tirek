import { useEffect, useRef, useState } from 'react'
import { useFreshScreen } from './freshScreen'
import { useLang } from './lang'
import LangSwitch from './LangSwitch'
import Safety from './Safety'
import { BODIES } from './ui/body'
import { Picture } from './ui/BodyArt'
import { useSvgId } from './ui/useSvgId'
import Go from './ui/Go'

// Шаг живёт в истории браузера: «Назад» возвращает на прошлый, а не уводит с сайта.
// deep: сколько записей мы добавили, в конце снимаем их все
const place = (): { step: number; deep: number } => history.state?.intro ?? { step: 0, deep: 0 }

// Три шага один раз. «Пропустить» ведёт к безопасности, а не мимо неё
export default function Onboarding({ onDone }: { onDone: () => void }) {
  const { T } = useLang()
  const [step, setStep] = useState(() => place().step)
  const leaving = useRef(false)
  const last = T.intro.length - 1
  useFreshScreen(step)

  useEffect(() => {
    const onPopState = () => { if (!leaving.current) setStep(place().step) }
    addEventListener('popstate', onPopState)
    return () => removeEventListener('popstate', onPopState)
  })

  function goTo(next: number) {
    history.pushState({ ...history.state, at: (history.state?.at ?? 0) + 1, intro: { step: next, deep: place().deep + 1 } }, '')
    setStep(next)
  }
  function finish() {
    if (leaving.current) return // переход назад не мгновенный
    if (!place().deep) return onDone() // go(0) перезагрузил бы страницу
    leaving.current = true
    addEventListener('popstate', onDone, { once: true }) // once: onDone сам может пойти назад
    history.go(-place().deep)
  }

  return (
    <div className="page">
      <main className="split intro">
        <section className="ui-scene dark">
          <div className="bar">
            {step === 0 ? <LangSwitch /> : <span />}
            {step < last && <button type="button" className="ui-btn ui-btn--quiet" onClick={() => goTo(last)}>{T.skip}</button>}
          </div>
          <div className="art">
            {step === 0 && <Picture pose="knee-close" className="close" dot="knee" />}
            {step === 1 && <Place />}
            {step === 2 && <Picture pose="stand-front" className="stand" />}
          </div>
        </section>
        <section className="ui-sheet">
          <div className="dots" role="img" aria-label={T.step(step + 1, last + 1)}>
            {T.intro.map((_, i) => <i key={i} className={i === step ? 'on' : undefined} />)}
          </div>
          {/* Все шаги в одной ячейке: заголовок и кнопка не прыгают. hidden тут прячет через visibility */}
          <div className="steps">
            {T.intro.map(([title, text], i) => (
              <div key={i} hidden={i !== step}>
                <h1 tabIndex={-1} className="ui-title ui-title--inner">{title}</h1>
                {i < last ? <p className="ui-muted">{text}</p> : <><Safety /><p className="ui-small ui-muted">{T.privacy}</p></>}
              </div>
            ))}
          </div>
          <Go onClick={() => (step < last ? goTo(step + 1) : finish())}>{step < last ? T.next : T.gotIt}</Go>
        </section>
      </main>
    </div>
  )
}

const TALL = 173 // рост на рисунке
const X = 40 // где стоит человек

// Телефон на стуле, человек в двух метрах, лицом к нему. Единица это 1 см, пол на 183
function Place() {
  const { T } = useLang()
  const id = useSvgId()
  const { w, h } = BODIES['stand-side']
  const wide = (TALL * w) / h
  return (
    <svg viewBox="0 0 300 226" preserveAspectRatio="xMidYMax meet" aria-hidden strokeLinecap="round">
      <defs>
        <linearGradient id={`w${id}`} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#a8ecd0" /><stop offset=".5" stopColor="#4f9c83" /><stop offset="1" stopColor="#215a49" /></linearGradient>
        <linearGradient id={`v${id}`} gradientUnits="userSpaceOnUse" x1="252" y1="0" x2="20" y2="0"><stop stopColor="#5dffb0" stopOpacity=".3" /><stop offset="1" stopColor="#5dffb0" stopOpacity=".02" /></linearGradient>
      </defs>
      <path d="M251 122L14 4v186z" fill={`url(#v${id})`} />
      <path d="M0 183h300M288 60v123" stroke="var(--border)" strokeWidth="1.4" />
      <ellipse cx={X + 2} cy="184" rx="27" ry="3.4" fill="#04140f" opacity=".55" /><ellipse cx="258" cy="184" rx="30" ry="3" fill="#04140f" opacity=".55" />
      <image href="/img/stand-side.webp" width={wide} height={TALL} transform={`translate(${X + wide / 2} ${183 - TALL}) scale(-1 1)`} />
      <g stroke="#2a6a56" strokeWidth="4"><path d="M243 142l-2 41" /><path d="M268 142l4 41" /></g>
      <g stroke="#4f9c83" strokeWidth="4.6"><path d="M233 142l-3.5 41" /><path d="M276 142l4 41" /><path d="M274 138l7.5-50" /></g>
      <path d="M279.6 88c1-6 6-5 5.4 0l-3.4 24c-.8 5-6 4.4-5.4-.5z" fill={`url(#w${id})`} />
      <path d="M228 139c0-3 2-4.5 5-4.5h42c4 0 5 2 4.5 4.5s-2 5-5 5h-41c-4 0-5.5-2-5.5-5z" fill={`url(#w${id})`} />
      <g transform="rotate(13 256 134)"><rect x="251" y="107" width="13.5" height="27" rx="2.6" fill="#04140f" stroke="var(--selected)" strokeWidth="1.5" /><circle cx="257.7" cy="111.3" r="1.5" fill="#5dffb0" /></g>
      <path d="M40 202h81M171 202h81M40 196.5v11M252 196.5v11" stroke="var(--text)" strokeWidth="1.5" />
      <text x="146" y="208.5" textAnchor="middle" fill="var(--text)" className="meters">{T.meters}</text>
    </svg>
  )
}
