import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // GitHub Pages project sites are served from /<repo-name>/, while a
  // custom domain is served from /. The deploy workflow sets VITE_BASE
  // ('/' when public/CNAME exists, '/acquisitions-board/' otherwise).
  // Local production builds default to the project path; dev stays at /.
  base:
    process.env.VITE_BASE ??
    (mode === 'production' ? '/acquisitions-board/' : '/'),
}))
