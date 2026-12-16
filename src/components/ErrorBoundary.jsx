import { Component } from 'react';

/* ─────────── ErrorBoundary — جلوگیری از صفحه سفید در خطای رندر ─────────── */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    // گزارش‌گیری محلی برای دیباگ — در محیط عملیاتی می‌توان به سرویس لاگ متصل کرد
    console.error('[NexusArena] render error:', error, info?.componentStack);
  }

  handleReload = () => {
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div dir="rtl" className="grid min-h-screen place-items-center bg-[#04060f] px-4">
        <div className="glass-strong w-full max-w-lg rounded-2xl border border-red-400/40 p-8 text-center">
          <div className="mx-auto mb-5 grid h-16 w-16 place-items-center rounded-full bg-red-500/15 text-3xl">
            ⚠️
          </div>
          <h1 className="font-display text-xl font-black text-white">یک خطای غیرمنتظره رخ داد</h1>
          <p className="mt-3 text-sm leading-6 text-slate-400">
            بخشی از رابط کاربری از کار افتاد. نگران نباش، اطلاعات حساب و کشور تو در جای امن ذخیره شده است.
          </p>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <button
              onClick={this.handleReload}
              className="rounded-xl bg-gradient-to-r from-cyan-400 to-fuchsia-500 px-6 py-2.5 text-sm font-bold text-slate-950 transition hover:brightness-110"
            >
              بارگذاری مجدد
            </button>
            <a
              href="/"
              className="rounded-xl border border-white/15 bg-white/5 px-6 py-2.5 text-sm font-bold text-slate-200 transition hover:bg-white/10"
            >
              بازگشت به خانه
            </a>
          </div>
        </div>
      </div>
    );
  }
}
