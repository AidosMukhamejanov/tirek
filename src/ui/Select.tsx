import Icon from './icons'

type Props = { id?: string; label?: string; value: number; options: { value: number; text: string }[]; onChange: (value: number) => void }

// Родной список: на телефоне он открывается системным, крупным. Имя даёт label: свой, рядом (id) или невидимый
export default function Select({ id, label, value, options, onChange }: Props) {
  return (
    <span className="ui-select">
      <select id={id} aria-label={label} value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.text}</option>)}
      </select>
      <Icon name="down" size={16} />
    </span>
  )
}
