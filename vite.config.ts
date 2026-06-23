import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// In production the app is served from a GitHub Pages project subpath
// (https://<user>.github.io/floorplan-mapper/); during local dev it stays at /.
// https://vitejs.dev/config/
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/floorplan-mapper/' : '/',
  plugins: [react()],
  server: {
    open: true,
  },
}))
