import { cn } from '../../utils/cn';

/* ─────────── PageWrapper — NEXUS ORBIT v11 ───────────
   قاب صفحه؛ ترنزیشن ورود صفحات در App.jsx به‌صورت سبک مدیریت می‌شود.
───────────────────────────────────────────────────── */
export default function PageWrapper({ className, children, ...rest }) {
  return (
    <div className={cn('nx-page relative min-h-screen pt-16', className)} {...rest}>
      <div className="relative z-10">{children}</div>
    </div>
  );
}
