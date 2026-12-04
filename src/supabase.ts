
import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY

console.log('URL SUPABASE:', supabaseUrl)

if (!supabaseUrl || !supabaseKey) {
  throw new Error('Configure a URL e a chave publicável no arquivo .env')
}

export const supabase = createClient(supabaseUrl, supabaseKey)
