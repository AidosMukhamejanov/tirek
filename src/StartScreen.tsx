// Первый экран: дисклеймер из ТЗ и кнопка Начать
export default function StartScreen({ onStart }: { onStart: () => void }) {
  return (
    <main
      style={{
        minHeight: '100svh', boxSizing: 'border-box', padding: 24, gap: 16,
        display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center',
      }}
    >
      <h1>Tirek</h1>
      <p>Помогает выполнять упражнения, назначенные врачом.</p>

      <div style={{ maxWidth: 360, padding: 16, borderRadius: 12, border: '2px solid #FFB300', color: 'var(--text-h)' }}>
        <p><strong>При острой боли немедленно прекратите упражнение и обратитесь к врачу.</strong></p>
        <p style={{ marginTop: 8 }}>Tirek не является медицинским изделием и не ставит диагнозы.</p>
      </div>

      <p>Видео с камеры обрабатывается на телефоне и никуда не отправляется.</p>

      {/* подготовка к этапу 2 для включения звука на iOS */}
      <button
        type="button"
        onClick={onStart}
        style={{
          width: '100%', maxWidth: 360, minHeight: 56, border: 'none', borderRadius: 12,
          background: '#00E676', color: '#06230F', font: 'bold 20px system-ui, sans-serif',
        }}
      >
        Начать
      </button>
    </main>
  )
}
