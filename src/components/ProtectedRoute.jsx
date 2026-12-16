import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';

export default function ProtectedRoute({ children }) {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  // undefined = هنوز در حال بررسی سشن
  const [sessionUser, setSessionUser] = useState(undefined);
  const redirectRef = useRef(false);

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (mounted) setSessionUser(data?.session?.user || null);
    });
    return () => { mounted = false; };
  }, []);

  /* ریدایرکت فقط یک‌بار انجام می‌شود؛ رندرکردن <Navigate> داخل
     AnimatePresence باعث فراخوانی تکراری و لوپ می‌شد. */
  useEffect(() => {
    if (sessionUser !== null || user || redirectRef.current) return;
    redirectRef.current = true;
    navigate('/login', { replace: true, state: { from: location } });
  }, [sessionUser, user, navigate, location]);

  // ⏳ هنوز داریم سشن رو چک می‌کنیم → صفحه لودینگ (نه ریدایرکت!)
  if (sessionUser === undefined) {
    return (
      <div className="grid min-h-screen place-items-center bg-[#05050e]">
        <div className="h-12 w-12 animate-spin rounded-full border-4 border-cyan-400 border-t-transparent" />
      </div>
    );
  }

  // ❌ واقعاً سشن وجود نداره → در حال انتقال به ورود
  if (!sessionUser && !user) {
    return (
      <div className="grid min-h-screen place-items-center bg-[#05050e]">
        <div className="h-12 w-12 animate-spin rounded-full border-4 border-cyan-400 border-t-transparent" />
      </div>
    );
  }

  // ⏳ سشن هست ولی AuthContext هنوز داره user رو ست می‌کنه → صبر کن
  if (!user) {
    return (
      <div className="grid min-h-screen place-items-center bg-[#05050e]">
        <div className="h-12 w-12 animate-spin rounded-full border-4 border-cyan-400 border-t-transparent" />
      </div>
    );
  }

  return children;
}
