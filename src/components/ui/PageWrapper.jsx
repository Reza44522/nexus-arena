import { motion } from 'framer-motion';
import { useLocation } from 'react-router-dom';
import { cn } from '../../utils/cn';

/* ─────────── PageWrapper — NEXUS UI v10 ───────────
   ترنزیشن ورود صفحات + قاب تله‌متری بالای هر صفحه
───────────────────────────────────────────────── */
export default function PageWrapper({ className, children, ...rest }) {
  const { pathname } = useLocation();
  const route = pathname === '/' ? 'HOME' : pathname.replace(/^\//, '').split('/')[0].toUpperCase() || 'ARENA';

  return (
    <motion.div
      initial={{ opacity: 0, y: 14, filter: 'blur(6px)' }}
      animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className={cn('nx-page relative min-h-screen pt-16', className)}
      {...rest}
    >
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 z-0 h-px bg-gradient-to-r from-transparent via-cyan-400/35 to-transparent" />
      <div aria-hidden="true" className="pointer-events-none absolute left-5 top-20 z-0 hidden items-center gap-2 font-mono text-[7px] tracking-[0.35em] text-cyan-300/25 md:flex">
        <span className="h-1 w-1 rounded-full bg-cyan-400/50" />
        {route} // SECTOR 07
      </div>
      <div aria-hidden="true" className="pointer-events-none absolute right-5 top-20 z-0 hidden font-mono text-[7px] tracking-[0.35em] text-fuchsia-300/20 md:block">
        NX-2086 // ONLINE
      </div>
      <div className="relative z-10">{children}</div>
    </motion.div>
  );
}
