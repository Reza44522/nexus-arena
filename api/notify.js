/* Vercel Serverless Function — اطلاع‌رسانی خودکار رویدادها به کانال‌ها
   مسیر: POST /api/notify
   منطق در server/notifyCore.js است و توکن روبیکا/تلگرام فقط روی سرور خوانده می‌شود. */
import { handleNotify } from '../server/notifyCore.js';

export default async function handler(req, res) {
  return handleNotify(req, res);
}
