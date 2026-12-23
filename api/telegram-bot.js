/* Vercel Serverless Function — وب‌هوک ربات تلگرام (عضویت اجباری + پنل ادمین)
   مسیر: POST /api/telegram-bot
   احراز هویت با هدر X-Telegram-Bot-Api-Secret-Token (یا ?secret=...)
   منطق در server/telegramBotCore.js است و توکن/secret فقط روی سرور خوانده می‌شود. */
import { handleTelegramBot } from '../server/telegramBotCore.js';

export default async function handler(req, res) {
  return handleTelegramBot(req, res);
}
