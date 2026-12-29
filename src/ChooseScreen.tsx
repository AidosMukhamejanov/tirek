import type { Side } from './cv/angle'
import type { Exercise } from './cv/exercise'
import { EXERCISES } from './cv/exercises'
import Poses from './Poses'
import { T } from './texts'

// Список строится из EXERCISES: новое упражнение появится само
export default function ChooseScreen({ side, onChoose }: { side: Side; onChoose: (exercise: Exercise) => void }) {
  return (
    <main className="page" style={{ padding: 16 }}>
      <p style={{ fontWeight: 800, color: 'var(--muted)' }}>Tirek</p>
      <h1 tabIndex={-1}>{T.choose}</h1>
      <ul className="exercises">
        {EXERCISES.map((e) => (
          <li key={e.id}>
            <button type="button" className="exercise dark" onClick={() => onChoose(e)}>
              <span style={{ flex: '0 0 52%', height: 112 }}><Poses exercise={e} side={side} /></span>
              <span style={{ flex: '1 1 110px', minWidth: 0 }}>
                <strong style={{ display: 'block', fontSize: 20, lineHeight: 1.2 }}>{e.name}</strong>
                <span style={{ display: 'block', marginTop: 6, fontSize: 15, lineHeight: 1.3, color: 'var(--muted)' }}>
                  {T.view[e.cameraOrientation]}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p style={{ fontSize: 15, color: 'var(--muted)' }}>{T.tagline}</p>
    </main>
  )
}
