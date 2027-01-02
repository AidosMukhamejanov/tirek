import type { Ref } from 'react'

type Props<V extends string> = {
  labelledBy?: string
  label?: string
  describedBy?: string
  items: { value: V; text: string; lang?: string }[]
  value: V | null
  onPick: (value: V) => void
  firstRef?: Ref<HTMLButtonElement>
}

// Два коротких варианта, выбран один или пока ни одного
export default function Seg<V extends string>({ labelledBy, label, describedBy, items, value, onPick, firstRef }: Props<V>) {
  return (
    <div className="ui-seg" role="group" aria-label={label} aria-labelledby={labelledBy} aria-describedby={describedBy}>
      {items.map((item, i) => (
        <button key={item.value} ref={i ? undefined : firstRef} type="button" lang={item.lang} aria-pressed={item.value === value} onClick={() => onPick(item.value)}>{item.text}</button>
      ))}
    </div>
  )
}
