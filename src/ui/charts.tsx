import { type CSSProperties, type ReactNode } from 'react'
import { useLang } from '../lang'

// Рисунки данных. Все они aria-hidden: то же самое рядом написано словами
const f1 = (n: number) => n.toFixed(1)

// Доля сделанного, начинается сверху. value от 0 до 1. hidden: то же самое читает другое место экрана
export function Ring({ value, width, className = '', hidden, children }: { value: number; width: number; className?: string; hidden?: boolean; children: ReactNode }) {
  const R = 100 - width / 2
  const L = 2 * Math.PI * R
  const part = Math.min(1, Math.max(0, value))
  return (
    <div className={`ui-ring ${className}`} aria-hidden={hidden}>
      <svg viewBox="0 0 200 200" aria-hidden>
        <circle cx="100" cy="100" r={R} strokeWidth={width} />
        {part > 0 && <circle cx="100" cy="100" r={R} strokeWidth={width} strokeDasharray={`${f1(L * part)} ${f1(L)}`} transform="rotate(-90 100 100)" />}
      </svg>
      <div>{children}</div>
    </div>
  )
}

// Веер: 0° внизу, луч на каждый засчитанный повтор, край сектора это самый большой угол, пунктир это порог счёта
export function Fan({ roms, target }: { roms: number[]; target: number | null }) {
  const R = 100
  const best = Math.min(180, Math.max(...roms))
  const at = (deg: number, r: number) => ({ x: r * Math.sin((deg * Math.PI) / 180), y: r * Math.cos((deg * Math.PI) / 180) })
  const ray = (deg: number, r1: number, r2: number) => {
    const [a, b] = [at(deg, r1), at(deg, r2)]
    return { x1: a.x, y1: a.y, x2: b.x, y2: b.y }
  }
  const b = at(best, R)
  const top = Math.max(0, -b.y)
  const right = best >= 90 ? R : b.x
  return (
    <svg className="fan" viewBox={`-12 ${f1(-top - 18)} ${f1(right + 30)} ${f1(top + R + 34)}`} aria-hidden fill="none" strokeLinecap="round">
      <path d={`M0 0L0 100A100 100 0 0 0 ${f1(b.x)} ${f1(b.y)}Z`} fill="var(--data-band)" />
      {/* Одинаковые лучи легли бы друг на друга */}
      {[...new Set(roms)].map((rom) => <line key={rom} {...ray(Math.min(180, rom), 60, R - 3)} stroke="var(--data)" strokeWidth="1.5" />)}
      <path d={`M0 100A100 100 0 0 0 ${f1(b.x)} ${f1(b.y)}`} stroke="var(--data)" strokeWidth="4" />
      {Array.from({ length: Math.floor(best / 10) + 1 }, (_, i) => <line key={i} {...ray(i * 10, R + 7, R + (i % 3 ? 9 : 13))} stroke="var(--bone-far)" strokeWidth="1.5" />)}
      {target !== null && <line {...ray(target, 20, R + 13)} stroke="var(--text)" strokeWidth="2" strokeDasharray="1 5" />}
      <path d={`M0 100V0L${f1(b.x)} ${f1(b.y)}`} stroke="var(--bone)" strokeWidth="6" strokeLinejoin="round" />
      <circle cx={b.x} cy={b.y} r="5.5" fill="var(--joint)" stroke="var(--data)" strokeWidth="3" />
      <circle r="8" fill="var(--joint)" stroke="var(--data)" strokeWidth="3.5" />
    </svg>
  )
}

// Подпись к пунктиру на графиках
export const Threshold = ({ children }: { children: ReactNode }) => (
  <p className="ui-small ui-muted key">
    <svg width="26" height="4" aria-hidden><line x1="1" y1="2" x2="26" y2="2" stroke="currentColor" strokeWidth="2.5" strokeDasharray="1 5" strokeLinecap="round" /></svg>
    {children}
  </p>
)

const ERROR = 9 // ° ошибка камеры, подпись к полосе T.band

// Лучший угол от тренировки к тренировке. Не меньше двух точек. from и to: подписи краёв
export function Trend({ points, target, from, to }: { points: number[]; target: number; from: string; to: string }) {
  const [W, H, left] = [318, 208, 40]
  const lo = Math.floor((Math.min(target, ...points) - ERROR) / 10) * 10
  const hi = Math.ceil((Math.max(target, ...points) + ERROR) / 10) * 10
  const step = hi - lo > 60 ? 20 : 10
  const x = (i: number) => left + 8 + (i * (W - left - 16)) / (points.length - 1)
  const y = (v: number) => 14 + ((hi - v) * (H - 54)) / (hi - lo)
  const line = (shift = 0) => points.map((v, i) => `${f1(x(i))} ${f1(y(v + shift))}`)
  const grid = Array.from({ length: Math.floor((hi - lo) / step) + 1 }, (_, i) => lo + i * step)
    .filter((v) => Math.abs(y(v) - y(target)) > 18) // иначе подпись ляжет на порог
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {grid.map((v) => <g key={v}><line x1={left} x2={W} y1={y(v)} y2={y(v)} stroke="var(--divider)" /><text x="0" y={y(v) + 5}>{v}°</text></g>)}
      <path d={`M${line(ERROR).join('L')}L${line(-ERROR).reverse().join('L')}Z`} fill="var(--data-band)" />
      <line x1={left} x2={W} y1={y(target)} y2={y(target)} stroke="var(--text)" strokeWidth="2" strokeDasharray="1 6" />
      <text x="0" y={y(target) + 5} className="line">{target}°</text>
      <path d={`M${line().join('L')}`} stroke="var(--data)" strokeWidth="2.5" />
      {points.map((v, i) => i < points.length - 1
        ? <circle key={i} cx={x(i)} cy={y(v)} r="4" fill="var(--data)" />
        : <circle key={i} cx={x(i)} cy={y(v)} r="6.5" fill="var(--joint)" stroke="var(--data)" strokeWidth="3.5" />)}
      <text x={left} y={H - 6}>{from}</text>
      <text x={W} y={H - 6} textAnchor="end">{to}</text>
    </svg>
  )
}

// Повторы по дням, сегодня справа
export function Bars({ values, today }: { values: number[]; today: Date }) {
  const { T } = useLang()
  const max = Math.max(1, ...values)
  return (
    <div className="bars" aria-hidden>
      {values.map((v, i) => {
        const back = values.length - 1 - i // дней назад
        return (
          <span key={i} className={back ? undefined : 'now'}>
            <i className={v ? 'has' : undefined} style={{ '--v': v / max, animationDelay: `${i * 40}ms` } as CSSProperties} />
            {T.weekdays[(today.getDay() + 6 - back + 7) % 7]}
          </span>
        )
      })}
    </div>
  )
}

// Одно деление это один подход. Сделанное отличается и цветом, и высотой
export function Track({ done, total }: { done: number; total: number }) {
  return (
    <div aria-hidden className="ui-track">
      {Array.from({ length: total }, (_, i) => <i key={i} className={i < done ? 'is-on' : undefined} />)}
    </div>
  )
}

// Квадраты дней. weeks из weekLevels: новая неделя первой, в ней дни до сегодня
export function Days({ weeks }: { weeks: number[][] }) {
  const { T } = useLang()
  return (
    <div aria-hidden>
      <div className="days">
        <div className="names">{T.weekdays.map((day) => <span key={day}>{day}</span>)}</div>
        <div className="weeks">
          {weeks.map((week, k) => (
            <div key={k}>{week.map((level, i) => <i key={i} className={`a${level}${!k && i === week.length - 1 ? ' today' : ''}`} />)}</div>
          ))}
        </div>
      </div>
      <p className="legend">{T.fewer}{[0, 1, 2, 3, 4].map((level) => <i key={level} className={`a${level}`} />)}{T.greater}</p>
    </div>
  )
}
