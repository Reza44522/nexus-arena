import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { handleBattleAi } from './server/battleAiCore.js';

/* میان‌افزار توسعه: در `npm run dev` مسیر /api/battle-ai را مثل Vercel سرو می‌کند.
   متغیرهای غیر VITE_ (مثل AI_API_KEY) فقط در پروسهٔ سرور Node خوانده می‌شوند
   و هرگز وارد باندل کلاینت نمی‌شوند. */
function battleAiDevPlugin(mode) {
  return {
    name: 'battle-ai-dev-api',
    configureServer(server) {
      const env = loadEnv(mode, process.cwd(), '');
      [
        'AI_API_KEY', 'GAPGPT_API_KEY', 'AVALAI_API_KEY',
        'AI_BASE_URL', 'AI_API_BASE_URL', 'AI_MODEL', 'AI_PROVIDER_NAME', 'AI_MAX_TOKENS', 'AI_TIMEOUT_MS',
        'AI_FALLBACK_BASE_URL', 'AI_API_FALLBACK_BASE_URL', 'AI_FALLBACK_API_KEY', 'AI_FALLBACK_MODEL',
        'SUPABASE_URL', 'SUPABASE_ANON_KEY', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY',
      ].forEach((k) => {
        if (!process.env[k] && env[k]) process.env[k] = env[k];
      });

      server.middlewares.use('/api/battle-ai', (req, res) => {
        Promise.resolve(handleBattleAi(req, res)).catch((err) => {
          console.error('[battle-ai dev]', err);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('content-type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ ok: false, error: 'internal_error' }));
          }
        });
      });
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), battleAiDevPlugin(mode)],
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
}));
