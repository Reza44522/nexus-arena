import CountUp from './CountUp';
import { cn } from '../../utils/cn';

export default function StatCard({ icon, label, value, suffix = '', decimals = 0, accent = 'from-cyan-400 to-indigo-500', delay = 0 }) {
  return (
    <div
      className="glass nx-lift relative overflow-hidden rounded-2xl p-5"
      style={{ animationDelay: `${delay}s` }}
    >
      <div className={cn('grid h-11 w-11 place-items-center rounded-xl bg-gradient-to-br text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.25)]', accent)}>
        {icon}
      </div>
      <p className="mt-4 font-display text-2xl font-black text-white">
        <CountUp value={value} decimals={decimals} suffix={suffix} />
      </p>
      <p className="mt-1 text-xs tracking-wide text-slate-400">{label}</p>
    </div>
  );
}
