export function createSupabaseStateAdapter(client) {
  return {
    async load() {
      const { data, error } = await client
        .from('atlas_admin_state')
        .select('revision,state')
        .eq('id', 'singleton')
        .maybeSingle()
      if (error) throw new Error(`Impossible de charger l’état Atlas depuis Supabase: ${error.message}`)
      if (!data) throw new Error('La ligne singleton atlas_admin_state est absente; exécutez supabase/schema.sql.')
      return { revision: Number(data.revision), state: data.state }
    },

    async compareAndSwap(state, expectedRevision) {
      const { data, error } = await client
        .from('atlas_admin_state')
        .update({
          revision: expectedRevision + 1,
          state,
          updated_at: new Date().toISOString(),
        })
        .eq('id', 'singleton')
        .eq('revision', expectedRevision)
        .select('revision')
        .maybeSingle()
      if (error) throw new Error(`Impossible d’enregistrer l’état Atlas dans Supabase: ${error.message}`)
      return data ? Number(data.revision) : null
    },
  }
}
