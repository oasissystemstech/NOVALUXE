import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const serverEnv = loadEnv(mode, '.', '');
  const cleanKey = (v?: string) => (v || '').trim().replace(/^["']|["']$/g, '').trim();
  const mapsBrowserKey =
    cleanKey(serverEnv.VITE_GOOGLE_MAPS_API_KEY) ||
    cleanKey(process.env.VITE_GOOGLE_MAPS_API_KEY) ||
    cleanKey(serverEnv.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY) ||
    cleanKey(process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY) ||
    cleanKey(serverEnv.GOOGLE_MAPS_API_KEY) ||
    cleanKey(process.env.GOOGLE_MAPS_API_KEY);

  return {
    plugins: [react(), tailwindcss()],
    define: {
      __GOOGLE_MAPS_API_KEY__: JSON.stringify(mapsBrowserKey),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
