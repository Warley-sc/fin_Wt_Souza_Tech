import { createClient } from '@supabase/supabase-js'

// Só a chave pública (publishable/anon) entra aqui. Ela é segura no navegador
// porque quem protege os dados é o RLS do banco. Chave secreta: nunca.
const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

export const configured = Boolean(url && key)

export const supabase = createClient(url ?? 'https://nao-configurado.invalid', key ?? 'nao-configurado', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
})
