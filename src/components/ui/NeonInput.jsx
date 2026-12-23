import { cn } from '../../utils/cn';

export default function NeonInput({ label, error, icon, className, id, ...props }) {
  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={id} className="block text-xs font-bold text-slate-300">
          {label}
        </label>
      )}
      <div className="relative">
        {icon && (
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-cyan-300/75">{icon}</span>
        )}
        <input
          id={id}
          className={cn(
            'w-full rounded-xl border border-white/10 bg-[#080d19]/85 px-4 py-3 text-sm text-white outline-none transition-colors duration-200 placeholder:text-slate-500 focus:border-cyan-400/55 focus:shadow-[0_0_0_3px_rgba(56,189,248,0.14)]',
            icon && 'pl-11',
            error && 'border-rose-500/60',
            className
          )}
          {...props}
        />
      </div>
      {error && <p className="text-xs text-rose-400">{error}</p>}
    </div>
  );
}
