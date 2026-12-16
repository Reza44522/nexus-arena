import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 3000, host: true },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        // جدا کردن کتابخانه‌های سنگین از باندل اصلی → بارگذاری اولیه سریع‌تر
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          supabase: ['@supabase/supabase-js'],
          motion: ['framer-motion'],
          map: ['leaflet', 'topojson-client'],
          icons: ['lucide-react'],
        },
      },
    },
  },
});
