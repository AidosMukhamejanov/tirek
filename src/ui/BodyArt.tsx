import { useState, type CSSProperties, type ReactNode } from 'react'
import type { Joint, Side } from '../cv/angle'
import type { Exercise } from '../cv/exercise'
import { buildBody, poseAngles, type Point } from '../figure'
import { useLang } from '../lang'
import { BODIES } from './body'
import Icon from './icons'

type Pose = keyof typeof BODIES
type BodyJoint = keyof (typeof BODIES)['stand-side']['points']

// Как выглядят начало и конец. Упражнения здесь нет: покажем плоскую фигуру
const POSES: Record<string, { start: Pose; target: Pose } | undefined> = {
  squat: { start: 'stand-side', target: 'squat-target' },
  'arm-raise': { start: 'stand-front', target: 'arm-target' },
  'knee-flexion': { start: 'stand-side', target: 'knee-target' },
}

type PictureProps = {
  pose: Pose
  flip?: boolean // нарисована правая сторона, левая это зеркало
  dot?: BodyJoint // светящаяся точка: этот сустав меряем
  lazy?: boolean // картинка ниже первого экрана
  className?: string
  onError?: () => void
  children?: ReactNode // поверх тела, места в процентах от картинки
}

// Рост позы к стоящему: так начало и конец движения выходят в одном масштабе
const sized = (w: number, h: number, tall: number) => ({ aspectRatio: `${w}/${h}`, '--h': tall }) as CSSProperties

// Объёмное тело. Украшение: всё важное рядом написано словами
export function Picture({ pose, flip, dot, lazy, className = '', onError, children }: PictureProps) {
  const { w, h, points } = BODIES[pose]
  const [x, y] = dot ? points[dot] : []
  return (
    <div className={`body ${flip ? 'flip' : ''} ${className}`} style={sized(w, h, h / BODIES['stand-front'].h)} aria-hidden>
      <img src={`/img/${pose}.webp`} width={w} height={h} alt="" decoding="async" loading={lazy ? 'lazy' : undefined} onError={onError} />
      {dot && <i className="dot" style={{ left: `${flip ? 100 - x : x}%`, top: `${y}%` }} />}
      {children}
    </div>
  )
}

type Props = { exercise: Exercise; side: Side; at: 'start' | 'target'; dot?: boolean; lazy?: boolean }

// Поза упражнения. Картинки нет или она не скачалась: плоская фигура из тех же данных
export default function Body({ exercise, side, at, dot, lazy }: Props) {
  const [failed, setFailed] = useState(false)
  const pose = POSES[exercise.id]?.[at]
  if (!pose || failed) {
    return <div className="body flat" style={sized(140, 180, 1)} aria-hidden><Flat exercise={exercise} side={side} angle={poseAngles(exercise)[at]} /></div>
  }
  return (
    <Picture
      pose={pose}
      flip={side === 'left'}
      lazy={lazy}
      onError={() => setFailed(true)}
      dot={dot ? exercise.targetLandmarks[1] : undefined}
    />
  )
}

// Начало → конец движения: подготовка и загрузка
export function PosePair({ exercise, side }: { exercise: Exercise; side: Side }) {
  const { T } = useLang()
  return (
    <div className="duo">
      <div><Body exercise={exercise} side={side} at="start" />{T.startPose}</div>
      <Icon name="next" size={20} />
      <div><Body exercise={exercise} side={side} at="target" dot />{T.endPose}</div>
    </div>
  )
}

const ARM: Joint[] = ['shoulder', 'elbow', 'wrist']
const LEG = ['hip', 'knee', 'ankle', 'toe'] as const
const line = (points: Point[]) => points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')

function Flat({ exercise, side, angle }: { exercise: Exercise; side: Side; angle: number }) {
  const { head, nose, work, other } = buildBody(exercise, side, angle)
  const active = exercise.targetLandmarks.map((j) => work[j])
  return (
    <svg viewBox="-70 -166 140 180" fill="none" strokeLinecap="round" strokeLinejoin="round" stroke="var(--bone)" strokeWidth="9">
      <g stroke="var(--bone-far)">
        <polyline points={line(ARM.map((j) => other[j]))} />
        <polyline points={line(LEG.map((j) => other[j]))} />
      </g>
      <polygon points={line([work.shoulder, other.shoulder, other.hip, work.hip])} fill="var(--bone)" strokeWidth={exercise.cameraOrientation === 'side' ? 17 : 9} />
      <polyline points={line(LEG.map((j) => work[j]))} />
      <polyline points={line(ARM.map((j) => work[j]))} />
      <circle cx={head.x} cy={head.y} r="11" fill="var(--bone)" stroke="none" />
      <line x1={head.x} y1={head.y} x2={nose.x} y2={nose.y} strokeWidth="6" />
      {/* Рабочие суставы такие же, как скелет на видео */}
      <polyline points={line(active)} stroke="var(--go)" />
      {active.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r="5.5" fill="var(--joint)" stroke="var(--go)" strokeWidth="3" />)}
    </svg>
  )
}
