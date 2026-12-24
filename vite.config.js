import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { handleBattleAi } from './server/battleAiCore.js';
import { handleNotify } from './server/notifyCore.js';
import { handleRubikaBot } from './server/rubikaBotCore.js';
import { handleTelegramBot } from './server/telegramBotCore.js';
import { handleSimAi } from './server/simAiCore.js';

/* میان‌افزار توسعه: در `npm run dev` مسیرهای /api/battle-ai، /api/notify، /api/rubika-bot، /api/telegram-bot و /api/sim-ai را مثل Vercel سرو می‌کند.
   متغیرهای غیر VITE_ (مثل AI_API_KEY و توکن روبیکا) فقط در پروسهٔ سرور Node خوانده می‌شوند
   و هرگز وارد باندل کلاینت نمی‌شوند. */
function apiDevPlugin(mode) {
  return {
    name: 'api-dev-server',
    configureServer(server) {
      const env = loadEnv(mode, process.cwd(), '');
      [
        'AI_API_KEY', 'GAPGPT_API_KEY', 'AVALAI_API_KEY',
        'AI_BASE_URL', 'AI_API_BASE_URL', 'AI_MODEL', 'AI_PROVIDER_NAME', 'AI_MAX_TOKENS', 'AI_TIMEOUT_MS',
        'AI_FALLBACK_BASE_URL', 'AI_API_FALLBACK_BASE_URL', 'AI_FALLBACK_API_KEY', 'AI_FALLBACK_MODEL',
        'SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY',
        'RUBIKA_BOT_TOKEN', 'RUBIKA_CHAT_ID', 'RUBIKA_API_BASE',
        'RUBIKA_WEBHOOK_SECRET', 'RUBIKA_CHANNEL_USERNAME', 'RUBIKA_BOT_TIMEOUT_MS',
        'APP_URL', 'SITE_URL', 'BOT_BRAND_NAME', 'BOT_BRAND_TAGLINE', 'BOT_FOUNDER', 'BOT_TEAM', 'BOT_SOCIAL_RUBIKA',
        'TELEGRAM_BOT_TOKEN', 'TELEGRAM_BOT_API_TOKEN', 'TELEGRAM_CHANNEL_ID', 'TELEGRAM_CHAT_ID', 'TELEGRAM_API_BASE',
        'TELEGRAM_WEBHOOK_SECRET', 'TELEGRAM_CHANNEL_USERNAME', 'TELEGRAM_CHANNEL_URL', 'TELEGRAM_BOT_TIMEOUT_MS',
        'TELEGRAM_BOT_PUBLIC_URL',
        'NOTIFY_TIMEOUT_MS',
      ].forEach((k) => {
        if (!process.env[k] && env[k]) process.env[k] = env[k];
      });

      const routes = [
        ['/api/battle-ai', handleBattleAi, 'battle-ai'],
        ['/api/notify', handleNotify, 'notify'],
        ['/api/rubika-bot', handleRubikaBot, 'rubika-bot'],
        ['/api/telegram-bot', handleTelegramBot, 'telegram-bot'],
        ['/api/sim-ai', handleSimAi, 'sim-ai'],
      ];
      for (const [path, handler, label] of routes) {
        server.middlewares.use(path, (req, res) => {
          Promise.resolve(handler(req, res)).catch((err) => {
            console.error(`[${label} dev]`, err);
            if (!res.headersSent) {
              res.statusCode = 500;
              res.setHeader('content-type', 'application/json; charset=utf-8');
              res.end(JSON.stringify({ ok: false, error: 'internal_error' }));
            }
          });
        });
      }
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), apiDevPlugin(mode)],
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
