// Что не так с экраном прямо сейчас. Выполняется в странице. foreign: слова чужого языка, zoom: во сколько раз увеличена страница
// oxlint-disable-next-line no-unused-expressions
((foreign, zoom = 1) => {
  const min = 48 / zoom - 0.5
  const root = document.querySelector('dialog[open]') ?? document.querySelector('.rest, .stopped, .loading') ?? document.body
  const seen = (e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !e.closest('.sr')
  const short = (e) => `«${(e.ariaLabel ?? e.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 40)}»`
  const out = []
  const wide = document.documentElement.scrollWidth - innerWidth
  if (wide > 1) out.push(`прокрутка вбок ${wide}px`)

  for (const e of root.querySelectorAll('button, a, select, input, textarea, [role=switch]')) {
    if (!seen(e)) continue
    const r = e.getBoundingClientRect()
    if (r.height < min || r.width < min) out.push(`кнопка ${short(e)} ${Math.round(r.width)}×${Math.round(r.height)}`)
    if (!(e.ariaLabel ?? e.innerText ?? '').trim() && !e.labels?.length && !e.getAttribute('aria-labelledby')) out.push(`без имени: ${e.outerHTML.slice(0, 80)}`)
  }
  // +4: стрелка строки намеренно стоит на 4 px правее, в её рисунке там пусто
  for (const box of root.querySelectorAll('.ui-group, .ui-group > *')) if (seen(box) && box.scrollWidth > box.clientWidth + 4 && box.clientWidth) out.push(`выступает из группы: ${box.className} ${box.scrollWidth}>${box.clientWidth}`)
  for (const img of root.querySelectorAll('img:not([alt]), svg[role=img]:not([aria-label])')) out.push(`картинка без описания: ${img.outerHTML.slice(0, 80)}`)

  // Текст: за краем экрана или срезан родителем, который прячет лишнее
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const words = new Set()
  while (walk.nextNode()) {
    const node = walk.currentNode
    const e = node.parentElement
    if (!node.data.trim() || !seen(e) || e.closest('option, script, style')) continue
    for (const word of node.data.toLowerCase().match(/[а-яёәғқңөұүһі]{3,}/g) ?? []) words.add(word)
    const range = document.createRange()
    range.selectNodeContents(node)
    const button = e.closest('button, a')?.getBoundingClientRect()
    for (const r of range.getClientRects()) {
      if (r.left < -1 || r.right > innerWidth + 1) out.push(`за краем: «${node.data.trim().slice(0, 40)}»`)
      if (button && (r.left < button.left - 2 || r.right > button.right + 2)) out.push(`шире своей кнопки: «${node.data.trim().slice(0, 40)}»`)
      for (let up = e; up && up !== document.body; up = up.parentElement) {
        const s = getComputedStyle(up)
        if (s.overflowX === 'visible' && s.overflowY === 'visible') continue
        const box = up.getBoundingClientRect()
        const cutX = s.overflowX !== 'auto' && s.overflowX !== 'scroll' && (r.left < box.left - 1 || r.right > box.right + 1)
        const cutY = s.overflowY !== 'auto' && s.overflowY !== 'scroll' && (r.top < box.top - 3 || r.bottom > box.bottom + 3)
        if (cutX || cutY) out.push(`срезано: «${node.data.trim().slice(0, 40)}»`)
        break
      }
    }
  }
  const alien = foreign.filter((word) => words.has(word))
  if (alien.length) out.push(`чужой язык: ${alien}`)
  if (/undefined|NaN|\[object/.test(root.innerText)) out.push(`мусор в тексте: ${root.innerText.match(/.{0,20}(undefined|NaN|\[object).{0,20}/)[0]}`)
  return [...new Set(out)]
})
