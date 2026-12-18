import { useEffect, useRef, useState } from 'react'

export default function PoseCam() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let stream: MediaStream | null = null
    let cancelled = false 

    async function startCamera() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Камера недоступна: нужен HTTPS или localhost')
        }
        const s = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user' }, // Frontal Camera mode
          audio: false,
        })
        if (cancelled) {
          s.getTracks().forEach((t) => t.stop())
          return
        }
        stream = s
        if (videoRef.current) {
          videoRef.current.srcObject = s
        }
      } catch (e) {
        setError(e instanceof Error ? `${e.name}: ${e.message}` : String(e))
      }
    }

    startCamera()

    // Cleanup
    return () => {
      cancelled = true
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, []) // [] = start once 

  return (
    <div style={{ position: 'relative', width: '100%', maxWidth: 640, margin: '0 auto' }}>
      <video
        ref={videoRef}
        playsInline // iOS: не открывать полноэкранный плеер
        muted // без этого автоплей заблокирован
        autoPlay
        style={{ width: '100%', transform: 'scaleX(-1)', background: '#000' }} // зеркало
      />
      {error && <p style={{ color: 'red' }}>{error}</p>}
    </div>
  )
}
