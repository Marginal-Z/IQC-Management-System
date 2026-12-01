import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
export default defineConfig(({mode}) => ({
  plugins: [vue()],
  base: mode==='pages'?`/${process.env.GITHUB_REPOSITORY?.split('/')[1]??'IQC-Management-System'}/`:'/',
  build: { outDir: mode==='pages'?'dist/pages':'dist/web' },
  server: { port: 5173, proxy: { '/api': { target: 'http://127.0.0.1:3001', ws: true } } }
}));
