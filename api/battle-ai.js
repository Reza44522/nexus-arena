/* Vercel Serverless Function — پروکسی امن تحلیل هوش مصنوعی نبرد
   مسیر: POST /api/battle-ai
   منطق در server/battleAiCore.js است و کلید API فقط روی سرور خوانده می‌شود. */
import { handleBattleAi } from '../server/battleAiCore.js';

export default async function handler(req, res) {
  return handleBattleAi(req, res);
}
