import { cn } from '../../utils/cn';

/* ─────────── SectionTitle — NEXUS ORBIT v11 ─────────── */
export default function SectionTitle({ center = false, tag, title, subtitle, className, ...rest }) {
  return (
    <div className={cn('mb-10', center && 'text-center', className)} {...rest}>
      {tag && (
        <span className="nx-chip">
          <span className="h-1 w-1 rounded-full bg-cyan-300" />
          {tag}
        </span>
      )}

      <h2 className="mt-3 font-display text-2xl font-black text-white sm:text-3xl">
        {title}
      </h2>

      {subtitle && (
        <p className={cn('mt-3 text-sm leading-7 text-slate-400 sm:text-base', center && 'mx-auto max-w-2xl')}>
          {subtitle}
        </p>
      )}

      <div className={cn('mt-4 flex items-center gap-2', center && 'justify-center')}>
        <span className="h-px w-12 bg-gradient-to-r from-transparent to-cyan-400/60" />
        <span className="h-1 w-1 rounded-full bg-cyan-300/80" />
        <span className="h-px w-12 bg-gradient-to-l from-transparent to-indigo-400/60" />
      </div>
    </div>
  );
}
