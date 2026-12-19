import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ShieldCheck, X, LogIn, Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { cn } from '../utils/cn';

const TONES = {
  amber: {
    border: 'border-amber-500/30',
    icon: 'text-amber-300',
    focus: 'focus:border-amber-400/50',
    button: 'from-amber-500 to-red-500',
  },
  cyan: {
    border: 'border-cyan-400/30',
    icon: 'text-cyan-300',
    focus: 'focus:border-cyan-400/50',
    button: 'from-cyan-400 to-fuchsia-500',
  },
};

/* 🔐 جعبهٔ ورود مخصوص ادمین — در هر وضعیتی (قفل سایت / بسته‌بودن سیزن) کار می‌کند */
export default function AdminLoginBox({ tone = 'cyan', defaultOpen = false, onSuccess, className = '' }) {
  const { loginAdmin } = useAuth();
  const [open, setOpen] = useState(defaultOpen);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const t = TONES[tone] || TONES.cyan;

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setErr('');
    setBusy(true);
    try {
      const res = await loginAdmin({ email, password });
      if (!res.ok) {
        setErr(res.error || 'ورود ادمین ممکن نشد');
        return;
      }
      setPassword('');
      setOpen(false);
      if (typeof onSuccess === 'function') onSuccess(res.user);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={cn('w-full', className)}>
      <button
        type="button"
        onClick={() => { setOpen((v) => !v); setErr(''); }}
        className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/5 py-2.5 text-xs font-bold text-slate-300 transition hover:bg-white/10 hover:text-white"
      >
        {open ? <X size={14} /> : <ShieldCheck size={14} className={t.icon} />}
        {open ? 'بستن' : 'ورود مخصوص ادمین'}
      </button>

      <AnimatePresence>
        {open && (
          <motion.form
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            onSubmit={submit}
            className="overflow-hidden"
          >
            <div className={cn('mt-2 space-y-2 rounded-2xl border bg-[#0b0714]/90 p-4', t.border)}>
              <p className="text-center text-[10px] leading-5 text-slate-400">
                ورود ادمین مستقل از وضعیت سیزن و قفل سایت فعال است.
              </p>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ایمیل ادمین"
                className={cn('w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none', t.focus)}
              />
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="رمز عبور"
                className={cn('w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none', t.focus)}
              />
              {err && <p className="text-xs font-bold text-red-400">{err}</p>}
              <button
                type="submit"
                disabled={busy}
                className={cn('flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r py-2.5 text-sm font-black text-slate-950 transition hover:brightness-110 disabled:opacity-50', t.button)}
              >
                {busy ? <Loader2 size={15} className="animate-spin" /> : <LogIn size={15} />}
                ورود ادمین
              </button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>
    </div>
  );
}
