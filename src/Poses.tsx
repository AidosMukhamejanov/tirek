import type { Joint, Side } from './cv/angle'
import type { Exercise } from './cv/exercise'
import { buildBody, poseAngles, type Point } from './figure'

const CELL = 136 // ширина места под одну фигуру
const ARM: Joint[] = ['shoulder', 'elbow', 'wrist']
const LEG = ['hip', 'knee', 'ankle', 'toe'] as const
const line = (points: Point[]) => points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')

function Body({ exercise, side, angle, x }: { exercise: Exercise; side: Side; angle: number; x: number }) {
  const { head, nose, work, other } = buildBody(exercise, side, angle)
  const active = exercise.targetLandmarks.map((j) => work[j])
  return (
    <g transform={`translate(${x} 0)`} strokeWidth="9" stroke="#fff">
      <g stroke="#7FA59D">
        <polyline points={line(ARM.map((j) => other[j]))} />
        <polyline points={line(LEG.map((j) => other[j]))} />
      </g>
      <polygon points={line([work.shoulder, other.shoulder, other.hip, work.hip])} fill="#fff" strokeWidth={exercise.cameraOrientation === 'side' ? 17 : 9} />
      <polyline points={line(LEG.map((j) => work[j]))} />
      <polyline points={line(ARM.map((j) => work[j]))} />
      <circle cx={head.x} cy={head.y} r="11" fill="#fff" stroke="none" />
      <line x1={head.x} y1={head.y} x2={nose.x} y2={nose.y} strokeWidth="6" />
      {/* Рабочие суставы такие же, как скелет на видео */}
      <polyline points={line(active)} stroke="#00E676" />
      {active.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r="5.5" fill="#fff" stroke="#00E676" strokeWidth="3" />
      ))}
    </g>
  )
}

// Исходное положение слева, конечное справа. Рисуется из данных упражнения
export default function Poses({ exercise, side }: { exercise: Exercise; side: Side }) {
  const { start, target } = poseAngles(exercise)
  return (
    <svg
      viewBox={`-6 -166 ${2 * CELL + 12} 180`}
      aria-hidden
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ display: 'block', width: '100%', maxHeight: '100%' }}
    >
      <rect x="4" y="3" width={CELL - 8} height="8" rx="4" fill="#2B645C" />
      <rect x={CELL + 4} y="3" width={CELL - 8} height="8" rx="4" fill="#2B645C" />
      <Body exercise={exercise} side={side} angle={start} x={CELL / 2} />
      <Body exercise={exercise} side={side} angle={target} x={CELL * 1.5} />
    </svg>
  )
}
