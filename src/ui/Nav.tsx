import { useLang } from '../lang'
import { TABS, type Tab } from '../route'
import Icon from './icons'

// Настоящие ссылки: адрес вкладки можно открыть и отправить
export default function Nav({ at, onOpen }: { at: Tab; onOpen: (tab: Tab) => void }) {
  const { T } = useLang()
  return (
    <nav className="ui-nav" aria-label={T.sections}>
      {TABS.map((tab) => (
        <a
          key={tab}
          href={`?screen=${tab}`}
          aria-current={tab === at ? 'page' : undefined}
          onClick={(e) => {
            e.preventDefault()
            onOpen(tab)
          }}
        >
          <Icon name={tab} />
          {T.tabs[tab]}
        </a>
      ))}
    </nav>
  )
}
