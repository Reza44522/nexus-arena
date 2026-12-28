import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';

const AuthContext = createContext(null);

export function getActiveRestriction(profile) {
  if (!profile || profile.deleted_at) return 'deleted';
  if (profile.status === 'active') return null;
  if (profile.status === 'banned' || profile.status === 'blocked') {
    if (profile.restrict_until && new Date(profile.restrict_until) < new Date()) return null;
    return profile.status;
  }
  return null;
}

/* ✅ تایم‌اوت — هرگز روی اسپلش گیر نکن */
const withTimeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);

  const loadProfile = async (userId) => {
    setProfileLoading(true);
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .is('deleted_at', null)
        .single();
      if (!error && data) {
        // انقضای محدودیت فقط به‌صورت نمایشی محاسبه می‌شود؛ تغییر واقعی در دیتابیس توسط expire_bans انجام می‌شود.
        if (data.status !== 'active' && data.restrict_until && new Date(data.restrict_until) < new Date()) {
          const local = { ...data, status: 'active', restrict_until: null, restrict_reason: null };
          setProfile(local);
          return local;
        }
        setProfile(data);
      }
      return data;
    } catch {
      return null;
    } finally {
      setProfileLoading(false);
    }
  };

  useEffect(() => {
    const initAuth = async () => {
      try {
        // آزادسازی محدودیت‌های منقضی — سمت دیتابیس (اگر تابع نصب شده باشد)
        supabase.rpc('expire_bans').then(() => {}, () => {});
        const { data: { session } } = await withTimeout(supabase.auth.getSession(), 8000);
        if (session?.user) {
          setUser(session.user);
          setLoading(false);             // ✅ سایت فوراً باز شود
          loadProfile(session.user.id);  // پروفایل در پس‌زمینه
          return;
        }
      } catch (e) {
        console.error('❌ initAuth — سوپابیس در دسترس نیست:', e);
      }
      setLoading(false);
    };
    initAuth();
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (event === 'SIGNED_IN' && session?.user) {
        setUser(session.user);
        await loadProfile(session.user.id);
      } else if (event === 'SIGNED_OUT') {
        setUser(null);
        setProfile(null);
        setProfileLoading(false);
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  /* ✅ پروفایل زنده: بن/آنبلاک/تغییرات همان لحظه اعمال شود */
  useEffect(() => {
    if (!user?.id) return;
    const ch = supabase
      .channel('profile-live-' + user.id)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${user.id}` },
        async (payload) => {
          const p = payload.new;
          if (!p) return;
          if (p.status !== 'active' && p.restrict_until && new Date(p.restrict_until) < new Date()) {
            setProfile({ ...p, status: 'active', restrict_until: null, restrict_reason: null });
            return;
          }
          setProfile(p);
        }
      )
      .subscribe();
    return () => supabase.removeChannel(ch);
  }, [user?.id]);

  const register = async ({ name, email, password }) => {
    if (name.trim().length < 3) return { ok: false, error: 'نام کاربری باید حداقل ۳ کاراکتر باشد' };
    if (password.length < 6) return { ok: false, error: 'رمز باید حداقل ۶ کاراکتر باشد' };
    // ⚠️ نقش کاربر هرگز از سمت مرورگر تعیین نمی‌شود؛ فقط دیتابیس تصمیم می‌گیرد.
    const { data, error } = await supabase.auth.signUp({
      email: email.trim().toLowerCase(),
      password,
      options: {
        data: {
          username: name.trim(),
          full_name: name.trim(),
        },
      },
    });
    if (error) {
      if (error.message.includes('already registered')) return { ok: false, error: 'این ایمیل قبلاً ثبت شده است' };
      if (/season_registration_closed|registration is closed/i.test(error.message || '')) {
        return { ok: false, error: 'سیزن در حال حاضر غیرفعال است.' };
      }
      return { ok: false, error: error.message };
    }
    // اگر هیچ ادمینی در سیستم نباشد، اولین کاربر توسط تابع امن دیتابیس مالک می‌شود.
    try {
      await supabase.rpc('bootstrap_first_admin');
    } catch (e) {
      /* اگر تابع نصب نشده باشد، بی‌صدا رد می‌شویم — مدیر می‌تواند دستی نقش بدهد */
    }
    return { ok: true, user: data.user };
  };

  const login = async ({ email, password }) => {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    if (error) {
      if (/season_login_closed|login is closed/i.test(error.message || '')) {
        return { ok: false, error: 'سیزن در حال حاضر غیرفعال است.' };
      }
      if (error.status === 400 || /invalid login credentials/i.test(error.message || '')) {
        return { ok: false, error: 'ایمیل یا رمز اشتباه است' };
      }
      return { ok: false, error: 'ورود در حال حاضر ممکن نیست؛ لطفاً دوباره تلاش کن' };
    }
    return { ok: true, user: data.user };
  };

  /* ورود ادمین — کاملاً مستقل از وضعیت سیزن (Trigger دیتابیس ادمین را در هر وضعیتی می‌پذیرد) */
  const loginAdmin = async ({ email, password }) => {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !password) {
      return { ok: false, code: 'invalid_credentials', error: 'ایمیل و رمز عبور را وارد کن' };
    }
    const { data, error } = await supabase.auth.signInWithPassword({ email: cleanEmail, password });
    if (error) {
      const badCreds = error.status === 400 || /invalid login credentials/i.test(error.message || '');
      if (badCreds) return { ok: false, code: 'invalid_credentials', error: 'ایمیل یا رمز اشتباه است' };
      return { ok: false, code: 'blocked', error: 'ورود ادمین ممکن نشد؛ اگر بازیکن هستید، سیزن در حال حاضر غیرفعال است.' };
    }
    const su = data?.user;
    if (!su) return { ok: false, code: 'blocked', error: 'ورود ادمین ممکن نشد؛ دوباره تلاش کن' };
    try {
      const { data: prof, error: profErr } = await supabase
        .from('profiles')
        .select('role, deleted_at')
        .eq('id', su.id)
        .maybeSingle();
      if (profErr) {
        await supabase.auth.signOut().catch(() => {});
        setUser(null);
        setProfile(null);
        return { ok: false, code: 'blocked', error: 'بررسی دسترسی ادمین ممکن نشد؛ دوباره تلاش کن' };
      }
      if (!prof || prof.deleted_at || prof.role !== 'admin') {
        await supabase.auth.signOut().catch(() => {});
        setUser(null);
        setProfile(null);
        return { ok: false, code: 'not_admin', error: '⛔ فقط ادمین می‌تواند وارد شود' };
      }
      setUser(su);
      await loadProfile(su.id);
      return { ok: true, user: su };
    } catch {
      await supabase.auth.signOut().catch(() => {});
      setUser(null);
      setProfile(null);
      return { ok: false, code: 'blocked', error: 'خطایی رخ داد، دوباره تلاش کن' };
    }
  };

  const logout = async () => {
    await supabase.auth.signOut();
    setUser(null);
    setProfile(null);
  };

  const updateProfile = async (updates) => {
    if (!user) return { ok: false, error: 'لاگین نیستید' };
    // امنیت: ستون‌های حساس (role, is_owner, status, deleted_at, ...) هرگز از سمت کلاینت تغییر نمی‌کنند.
    // فقط فیلدهای امن پذیرفته می‌شوند.
    const SAFE_FIELDS = ['username', 'full_name', 'avatar_url', 'bio', 'country_id', 'phone', 'telegram', 'rubika'];
    const safe = {};
    for (const k of SAFE_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(updates || {}, k)) safe[k] = updates[k];
    }
    if (Object.keys(safe).length === 0) return { ok: false, error: 'هیچ فیلد مجازی برای به‌روزرسانی وجود ندارد' };
    const { data, error } = await supabase.from('profiles').update(safe).eq('id', user.id).select().single();
    if (error) return { ok: false, error: error.message };
    setProfile(data);
    return { ok: true };
  };

  const getAllUsers = async () => {
    if (profile?.role !== 'admin') return [];
    const { data } = await supabase
      .from('profiles')
      .select('*')
      .is('deleted_at', null)
      .order('created_at', { ascending: false });
    return data || [];
  };

  const deleteUser = async (userId) => {
    if (profile?.role !== 'admin') return { ok: false, error: 'دسترسی ندارید' };
    if (userId === user.id) return { ok: false, error: 'نمی‌توانید حساب خودتان را حذف کنید' };
    // مسیر امن: تصمیم نهایی سمت دیتابیس
    const rpc = await supabase.rpc('admin_delete_user', { p_user_id: userId });
    if (!rpc.error) {
      if (rpc.data && rpc.data.ok === false) return { ok: false, error: rpc.data.error };
      return { ok: true };
    }
    console.warn('[auth] admin_delete_user در دسترس نیست؛ اسکریپت SQL امن‌سازی را اجرا کنید.');
    const { data: targetUser } = await supabase
      .from('profiles')
      .select('is_owner, role, username')
      .eq('id', userId)
      .single();
    if (!targetUser) return { ok: false, error: 'کاربر یافت نشد' };
    if (targetUser.is_owner) return { ok: false, error: 'مالک سیستم قابل حذف نیست' };
    if (targetUser.role === 'admin' && !profile?.is_owner) {
      return { ok: false, error: 'فقط مالک می‌تواند ادمین‌ها را حذف کند' };
    }
    const { error } = await supabase
      .from('profiles')
      .update({ deleted_at: new Date().toISOString(), status: 'deleted' })
      .eq('id', userId);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  };

  const promoteUser = async (userId) => {
    if (profile?.role !== 'admin') return { ok: false, error: 'دسترسی ندارید' };
    const { data, error } = await supabase.rpc('admin_set_role', { p_user_id: userId, p_role: 'admin' });
    if (!error) {
      if (data && data.ok === false) return { ok: false, error: data.error };
      return { ok: true };
    }
    console.warn('[auth] admin_set_role در دسترس نیست؛ اسکریپت SQL امن‌سازی را اجرا کنید.');
    const { error: e2 } = await supabase.from('profiles').update({ role: 'admin' }).eq('id', userId);
    if (e2) return { ok: false, error: e2.message };
    return { ok: true };
  };

  const moderateUser = async (userId, { status, hours = 0, reason = null }) => {
    if (profile?.role !== 'admin') return { ok: false, error: 'دسترسی ندارید' };
    if (userId === user.id) return { ok: false, error: 'نمی‌توانید خودتان را محدود کنید' };
    const until = hours > 0 ? new Date(Date.now() + hours * 3600000).toISOString() : null;
    const rpc = await supabase.rpc('admin_set_user_status', {
      p_user_id: userId,
      p_status: status,
      p_reason: reason,
      p_until: until,
    });
    if (!rpc.error) {
      if (rpc.data && rpc.data.ok === false) return { ok: false, error: rpc.data.error };
      return { ok: true };
    }
    console.warn('[auth] admin_set_user_status در دسترس نیست؛ اسکریپت SQL امن‌سازی را اجرا کنید.');
    const { data: targetUser } = await supabase.from('profiles').select('is_owner').eq('id', userId).single();
    if (targetUser?.is_owner && !profile?.is_owner) {
      return { ok: false, error: 'فقط مالک می‌تواند مالک را مدیریت کند' };
    }
    const updates = { status, restrict_reason: reason, restrict_until: until };
    const { error } = await supabase.from('profiles').update(updates).eq('id', userId);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  };

  const sendNotification = async ({ userId, title, message, type }) => {
    if (profile?.role !== 'admin') return { ok: false, error: 'دسترسی ندارید' };
    const payload = {
      user_id: type === 'private' ? userId : null,
      title, message, type,
      sender_name: profile?.username || 'Admin',
    };
    // برای اعلان عمومی شناسهٔ ردیف را برمی‌گردانیم تا سرور بتواند آن را در کانال‌ها منتشر کند.
    // اعلان خصوصی بدون RETURNING درج می‌شود تا سیاست‌های RLS آن را محدود نکنند.
    if (type === 'private') {
      const { error } = await supabase.from('notifications').insert(payload);
      if (error) return { ok: false, error: error.message };
      return { ok: true };
    }
    const { data, error } = await supabase.from('notifications').insert(payload).select('id').single();
    if (error) return { ok: false, error: error.message };
    return { ok: true, id: data?.id || '' };
  };

  const sendFriendRequest = async (friendId) => {
    const { error } = await supabase.rpc('send_friend_request', { p_friend_id: friendId });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  };
  const respondFriendRequest = async (friendshipId, action) => {
    const { error } = await supabase.rpc('respond_friend_request', {
      p_friendship_id: friendshipId,
      p_action: action,
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  };
  const removeFriend = async (friendshipId) => {
    const { error } = await supabase.rpc('remove_friend', { p_friendship_id: friendshipId });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  };
  const sendPrivateMessage = async (toUserId, message) => {
    const { error } = await supabase.rpc('send_private_message', {
      p_to_user: toUserId,
      p_message: message,
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  };
  const reportUser = async (reportedId, reason, details = null) => {
    const { error } = await supabase.rpc('report_user', {
      p_reported_id: reportedId,
      p_reason: reason,
      p_details: details,
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  };

  const value = useMemo(
    () => ({
      user, profile, loading, profileLoading,
      login, loginAdmin, register, logout, updateProfile,
      getAllUsers, deleteUser, promoteUser,
      moderateUser, sendNotification,
      sendFriendRequest, respondFriendRequest, removeFriend,
      sendPrivateMessage, reportUser,
      isAdmin: profile?.role === 'admin',
      isOwner: profile?.is_owner === true,
    }),
    [user, profile, loading, profileLoading]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}