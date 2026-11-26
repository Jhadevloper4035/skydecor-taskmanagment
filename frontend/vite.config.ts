import { existsSync, readFileSync } from 'fs'
import { resolve } from 'path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

function loadPublicEnv(mode: string) {
  const envPath = resolve(__dirname, `../backend/.env.${mode}`)
  if (!existsSync(envPath)) return {}

  return Object.fromEntries(
    readFileSync(envPath, 'utf8')
      .split(/\r?\n/)
      .flatMap((line) => {
        const match = line.match(/^\s*(VITE_[A-Z0-9_]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^#\r\n]*?))\s*(?:#.*)?$/)
        return match ? [[match[1], match[2] ?? match[3] ?? match[4].trim()]] : []
      }),
  )
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const fileEnv = loadPublicEnv(mode)
  const containerEnv = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => key.startsWith('VITE_')),
  )
  const publicEnv = { ...fileEnv, ...containerEnv }

  return {
    // The shared files also contain backend-only values such as NODE_ENV and secrets.
    envDir: false,
    define: Object.fromEntries(
      Object.entries(publicEnv).map(([key, value]) => [`import.meta.env.${key}`, JSON.stringify(value)]),
    ),
    plugins: [react()],
    resolve: {
      alias: {
        "@": resolve(__dirname, "src"),
      },
    },
    server: {
      host: true,
      port: 5173,
      proxy: {
        '/api': {
          target: 'http://backend:4000',
          changeOrigin: true,
        },
      },
    },
  }
})
