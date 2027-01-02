// Сетка 24, линия 2, концы круглые. Цвет берётся у текста. Замкнутые формы залиты вполсилы: объём без второго цвета
const joint = (cx: number, cy: number) => <circle cx={cx} cy={cy} r="2.4" fill="currentColor" stroke="none" />

const soft = { fill: 'currentColor', fillOpacity: 0.2 }

const ICONS = {
  home: <path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z" {...soft} />,
  exercises: <><path d="M8 4.5l8.5 7L9.5 19.5" />{joint(8, 4.5)}{joint(16.5, 11.5)}{joint(9.5, 19.5)}</>,
  history: <path d="M4.5 9.2a8 8 0 1 1-.4 4.3M4 4.5v5h5M12 8v4.5l3 2" />,
  profile: <><circle cx="12" cy="8" r="4" {...soft} /><path d="M4.5 20c.8-3.8 3.7-6 7.5-6s6.7 2.2 7.5 6z" {...soft} /></>,
  settings: <><path d="M4 7h8.5M17.5 7H20M4 17h2.5M11.5 17H20" /><circle cx="15" cy="7" r="2.5" {...soft} /><circle cx="9" cy="17" r="2.5" {...soft} /></>,
  soundOn: <path d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4zM15.5 9a4 4 0 0 1 0 6M18 6a8.5 8.5 0 0 1 0 12" />,
  soundOff: <path d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4zM16 9.5l5 5M21 9.5l-5 5" />,
  play: <path d="M8 5.5v13L18.5 12z" fill="currentColor" />,
  pause: <path d="M8 6h1v12H8zM15 6h1v12h-1z" fill="currentColor" />,
  back: <path d="M15 5l-7 7 7 7" />,
  next: <path d="M9 5l7 7-7 7" />,
  down: <path d="M5 9l7 7 7-7" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  done: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  warning: <><path d="M12 4L2.8 19.5h18.4z" {...soft} /><path d="M12 10v4M12 16.8v.01" /></>,
  info: <><circle cx="12" cy="12" r="8.5" {...soft} /><path d="M12 11v5M12 8v.01" /></>,
  phone: <><rect x="7" y="2.5" width="10" height="19" rx="2" {...soft} /><path d="M11 18.5h2" /></>,
  frame: <><path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M12 11v2.5M12 13.5L10 17M12 13.5l2 3.5" /><circle cx="12" cy="8.5" r="1.2" /></>,
  angle: <path d="M14 5L4 19h16M11.5 19a7.5 7.5 0 0 0-3.1-6.1" />,
  // Подсказки на тренировке: куда двигаться
  lower: <path d="M12 4v15M5.5 13l6.5 6.5 6.5-6.5" />,
  higher: <path d="M12 20V5M5.5 11L12 4.5l6.5 6.5" />,
  turn: <path d="M4.5 12a7.5 4.6 0 1 1 7.5 4.6h-2M13 12.6l-3.6 4 3.6 4" />,
  trash: <path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v5M14 11v5" />,
}

export type IconName = keyof typeof ICONS

// Всегда рядом с текстом. Если текста нет, aria-label ставит кнопка
export default function Icon({ name, size = 24 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={{ flex: 'none' }}
    >
      {ICONS[name]}
    </svg>
  )
}
