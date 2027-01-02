// Кегль подсказки по числу знаков: любая входит в две строки, и полоса не двигает видео.
// Проверяет tests/e2e/screens.test.mjs на всех фразах
export function cueSize(text: string): '' | 'xs' | 's' | 'l' | 'xl' {
  const n = text.length
  return n <= 8 ? 'xs' : n === 9 ? 's' : n <= 21 ? '' : n <= 28 ? 'l' : 'xl'
}
export const cueHasIcon = (text: string) => text.length < 20 // длинной фразе место нужнее: со значком выходило три строки
