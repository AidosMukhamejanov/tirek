// Одно деление это один повтор. Сделанное отличается и цветом, и высотой
export default function Track({ reps, goal }: { reps: number; goal: number }) {
  return (
    <div aria-hidden style={{ display: 'flex', alignItems: 'flex-end', gap: goal > 25 ? 2 : 4, width: '100%', maxWidth: 480, height: 20 }}>
      {Array.from({ length: goal }, (_, i) => (
        <div
          key={i}
          style={{ flex: 1, borderRadius: 2, height: i < reps ? '100%' : '35%', background: i < reps ? '#00E676' : '#7FA59D' }}
        />
      ))}
    </div>
  )
}
