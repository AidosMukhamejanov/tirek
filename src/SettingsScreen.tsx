import { useState } from 'react'
import DeleteButton from './DeleteButton'
import { saveName, useLang } from './lang'
import LangSwitch from './LangSwitch'
import { readSessions } from './session'
import StorageNote from './StorageNote'
import Head from './ui/Head'
import { hasVoice } from './voice'

type Props = { sound: boolean; onSound: () => void; onBack: () => void; onDeleted: () => void }

export default function SettingsScreen({ sound, onSound, onBack, onDeleted }: Props) {
  const { lang, T } = useLang()
  const [stored, setStored] = useState(readSessions)
  const voiced = hasVoice(lang)
  const count = stored.state === 'ok' ? stored.sessions.length + stored.unread : 0
  const refresh = () => {
    setStored(readSessions())
    onDeleted()
  }
  return (
    <div className="page">
      <main className="split">
        <section className="ui-scene dark"><Head title={T.settings} onBack={onBack} /></section>
        <section className="ui-sheet">
          <section className="ui-group ui-group--list">
            <div className="ui-field"><strong>{T.language}</strong><LangSwitch /></div>
            <button type="button" className="ui-item" role="switch" aria-checked={sound && voiced} disabled={!voiced} onClick={onSound}>
              <strong className="ui-item__text">{T.soundOn}</strong><i className="ui-switch" />
            </button>
            {!voiced && <p className="ui-small ui-muted">{T.noVoice}</p>}
          </section>
          <StorageNote stored={stored}>
            {stored.state === 'broken' && (
              <DeleteButton button={T.deleteBroken} ask={T.deleteBrokenAsk} what={T.deleteBrokenWhat} onDeleted={refresh} />
            )}
          </StorageNote>
          <section className="ui-group">
            <h2 className="ui-h2">{T.records}</h2>
            {stored.state === 'ok' && <p><span className="ui-num">{count}</span> {T.workouts(count)}</p>}
            <p className="ui-small ui-muted">{T.recordsNote}</p>
            {count > 0 && (
              <DeleteButton
                button={T.deleteAll}
                ask={T.deleteAllAsk}
                what={T.deleteAllWhat(count)}
                onDeleted={() => {
                  saveName('') // вопрос об этом предупредил
                  refresh()
                }}
              />
            )}
          </section>
        </section>
      </main>
    </div>
  )
}
