import { existsSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Голос есть только там, где есть файлы: в сборке из git без них кнопки «Звук» не будет
  define: { 'import.meta.env.VOICED': JSON.stringify(['ru', 'kk'].filter((lang) => existsSync(`public/audio/${lang}`))) },
})
