/* Vercel Serverless Function — وب‌هوک ربات روبیکا (عضویت اجباری در /start)
   مسیر: POST /api/rubika-bot?secret=...
   منطق در server/rubikaBotCore.js است و توکن/secret فقط روی سرور خوانده می‌شود. */
import { handleRubikaBot } from '../server/rubikaBotCore.js';

export default async function handler(req, res) {
  return handleRubikaBot(req, res);
}
