import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseKey);

function createFallbackClient() {
  const result = () => ({ data: null, error: { message: 'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.' } });
  const queryChain = {
    select() { return this; },
    eq() { return this; },
    is() { return this; },
    maybeSingle() { return Promise.resolve(result()); },
    single() { return Promise.resolve(result()); },
    order() { return this; },
    limit() { return this; },
    insert() { return Promise.resolve(result()); },
    update() { return Promise.resolve(result()); },
    delete() { return Promise.resolve(result()); },
    upsert() { return Promise.resolve(result()); },
    then(resolve) { return Promise.resolve(result()).then(resolve); },
  };

  return {
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({
        data: {
          subscription: {
            unsubscribe() {},
          },
        },
      }),
      signOut: async () => ({ error: null }),
      signInWithPassword: async () => ({
        data: { user: null },
        error: { message: 'Supabase is not configured.' },
      }),
      signUp: async () => ({
        data: { user: null },
        error: { message: 'Supabase is not configured.' },
      }),
    },
    from: () => queryChain,
    rpc: async () => ({ data: null, error: { message: 'Supabase is not configured.' } }),
    channel: () => ({
      on() { return this; },
      subscribe() { return { unsubscribe() {} }; },
    }),
    removeChannel() {},
  };
}

if (!isSupabaseConfigured) {
  console.warn('⚠️ Supabase is not configured yet. App is running in fallback mode. Add .env.local with VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
}

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseKey)
  : createFallbackClient();
