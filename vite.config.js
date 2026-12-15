import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { resolve } from 'node:path';

const onMountedWindowsDrive =
  process.platform === 'linux' && /^\/mnt\/[a-z]\//i.test(import.meta.dirname);

export default defineConfig({
  // './' makes dist/ work on any static host, also under a sub-path (GitHub Pages).
  base: './',
  // WebXR only works on https (or localhost). basicSsl makes a self-signed certificate,
  // host:true exposes the dev server on the LAN so a Quest can open https://<laptop-ip>:5173
  plugins: [basicSsl()],
  server: {
    host: true,
    port: 5173,
    // WSL doesn't receive file change events when a Windows process edits this mount.
    watch: onMountedWindowsDrive ? { usePolling: true, interval: 300 } : undefined,
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        mindweb: resolve(import.meta.dirname, 'mindweb/index.html'),
        firstVersion: resolve(import.meta.dirname, 'first-version/index.html'),
      },
    },
  },
});
