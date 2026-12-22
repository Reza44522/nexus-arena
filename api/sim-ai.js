/* Vercel Serverless Function — پروکسی امن هوش مصنوعی شبیه‌ساز کشور
   مسیر: POST /api/sim-ai
   منطق در server/simAiCore.js است و کلید API فقط روی سرور خوانده می‌شود. */
import { handleSimAi } from '../server/simAiCore.js';

export default async function handler(req, res) {
  return handleSimAi(req, res);
}
