import { createClient } from '@supabase/supabase-js';
import { workerConfig } from './config.js';

export const supabase = createClient(
  workerConfig.supabaseUrl,
  workerConfig.supabaseAnonKey,
  {
    auth: {
      autoRefreshToken: true,
      persistSession: false,
      detectSessionInUrl: false,
    },
  },
);
