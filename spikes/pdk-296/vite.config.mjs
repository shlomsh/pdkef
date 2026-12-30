import { defineConfig } from 'vite';
export default defineConfig({ root: '/home/user/pdkef', cacheDir: '/tmp/vite296', server: { port: 4296, host: '127.0.0.1', hmr: false }, optimizeDeps: { include: ['@cantoo/pdf-lib', 'pdfjs-dist'] } });
