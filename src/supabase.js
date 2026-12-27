import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim()
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()

let validUrl = false
try {
  const url = new URL(supabaseUrl)
  validUrl = url.protocol === 'https:' || (
    url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)
  )
} catch {
  validUrl = false
}

export const supabaseConfigured = Boolean(validUrl && supabaseAnonKey)
export const supabase = supabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null
