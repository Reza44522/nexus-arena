import PageWrapper from '../ui/PageWrapper';

export default function AuthLayout({ children, title, subtitle }) {
  return (
    <PageWrapper>
      <div className="relative mx-auto flex min-h-[calc(100vh-7rem)] w-full max-w-7xl items-center justify-center px-4 pb-12">
        <div className="nx-surface relative w-full max-w-md p-6 sm:p-8">
          <header className="mb-7 text-center">
            <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-cyan-400 to-indigo-500 font-display text-xl font-black text-slate-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]">
              N
            </div>
            <h1 className="font-display text-2xl font-black text-white">{title}</h1>
            <p className="mt-2 text-sm text-slate-400">{subtitle}</p>
          </header>
          {children}
        </div>
      </div>
    </PageWrapper>
  );
}
