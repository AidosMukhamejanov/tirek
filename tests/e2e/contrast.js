// Контраст по худшей точке настоящей картинки под текстом. Два шага: собрать надписи и спрятать их, потом измерить снимок фона
export const collect = `(() => {
  const root = document.querySelector('dialog[open]') ?? document.querySelector('.rest, .stopped, .loading') ?? document.body
  document.head.insertAdjacentHTML('beforeend', '<style>*, *::before, *::after { animation: none !important; transition: none !important }</style>')
  const out = []
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  while (walk.nextNode()) {
    const node = walk.currentNode
    const e = node.parentElement
    if (!node.data.trim() || e.closest('.sr, option, :disabled, script, style') || !e.checkVisibility({ visibilityProperty: true })) continue
    const style = getComputedStyle(e)
    let opacity = 1
    for (let up = e; up; up = up.parentElement) opacity *= getComputedStyle(up).opacity
    const range = document.createRange()
    range.selectNodeContents(node)
    for (const r of range.getClientRects()) {
      const covered = [r.top + 1, r.top + r.height / 2, r.bottom - 1].some((y) => {
        const top = document.elementFromPoint(r.x + r.width / 2, y)
        return !top || !(e.contains(top) || top.contains(e))
      })
      if (r.width < 2 || covered) continue // хоть краем под чем-то или за экраном
      const size = parseFloat(style.fontSize)
      out.push({ text: node.data.trim().slice(0, 30), color: e.closest('svg') ? style.fill : style.color, opacity, big: size >= 24 || (size >= 18.66 && style.fontWeight >= 700),
        x: Math.max(0, Math.floor(r.x)), y: Math.max(0, Math.round(r.y + r.height * 0.18)), w: Math.ceil(r.width), h: Math.ceil(r.height * 0.64) })
    }
  }
  document.head.insertAdjacentHTML('beforeend', '<style>* { color: transparent !important; text-shadow: none !important } svg text { fill: transparent !important } button svg, a svg { visibility: hidden }</style>')
  return out
})()`

export const measure = (png, items) => `(async () => {
  const image = new Image()
  image.src = 'data:image/png;base64,${png}'
  await image.decode()
  const shot = new OffscreenCanvas(image.width, image.height).getContext('2d')
  shot.drawImage(image, 0, 0)
  const ink = new OffscreenCanvas(1, 1).getContext('2d')
  const rgba = (color) => { ink.clearRect(0, 0, 1, 1); ink.fillStyle = color; ink.fillRect(0, 0, 1, 1); return ink.getImageData(0, 0, 1, 1).data }
  const light = (...rgb) => { const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  return ${JSON.stringify(items)}.flatMap((o) => {
    const [w, h] = [Math.min(o.w, image.width - o.x), Math.min(o.h, image.height - o.y)]
    if (w < 1 || h < 1) return []
    const [r, g, b, a] = rgba(o.color)
    const alpha = (a / 255) * o.opacity
    const d = shot.getImageData(o.x, o.y, w, h).data
    let worst = 99
    for (let i = 0; i < d.length; i += 4) {
      const under = light(d[i], d[i + 1], d[i + 2])
      const text = light(...[r, g, b].map((v, k) => v * alpha + d[i + k] * (1 - alpha)))
      worst = Math.min(worst, (Math.max(under, text) + 0.05) / (Math.min(under, text) + 0.05))
    }
    return worst < (o.big ? 3 : 4.5) - 0.05 ? ['«' + o.text + '» ' + worst.toFixed(2)] : []
  })
})()`
