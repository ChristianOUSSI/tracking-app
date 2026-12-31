import { getCustomerStore } from './customerStore.js'
import { supabase, supabaseConfigured } from '../supabaseClient.js'

export async function loadCustomerAccount(userId) {
  if (!supabaseConfigured || !supabase) {
    throw new Error('Configurez Supabase pour synchroniser votre compte.')
  }
  const { data, error } = await supabase
    .from('customer_accounts')
    .select('shipments,preferences')
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw new Error(`Impossible de charger votre compte: ${error.message}`)
  return data
}

export async function saveCustomerAccount(userId, store = getCustomerStore(userId)) {
  if (!userId) return
  if (!supabaseConfigured || !supabase) {
    throw new Error('Configurez Supabase pour synchroniser votre compte.')
  }
  const { error } = await supabase
    .from('customer_accounts')
    .upsert({
      user_id: userId,
      shipments: store.getSavedShipments(),
      preferences: store.getPreferences(),
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' })
  if (error) throw new Error(`Impossible de synchroniser votre compte: ${error.message}`)
}
