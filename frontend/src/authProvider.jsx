import { useEffect, useMemo, useState } from 'react'
import { AuthContext } from './authContext.js'
import { supabase, supabaseConfigured } from './supabaseClient.js'

export default function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(supabaseConfigured)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!supabase) {
      return undefined
    }

    let authEventVersion = 0
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      authEventVersion += 1
      setUser(session?.user || null)
      setError('')
      setLoading(false)
    })
    const initialVersion = authEventVersion
    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (authEventVersion !== initialVersion) return
      if (sessionError) {
        setError(sessionError.message)
      } else {
        setUser(data.session?.user || null)
      }
      setLoading(false)
    }).catch((sessionError) => {
      if (authEventVersion !== initialVersion) return
      setError(sessionError.message || 'Impossible de vérifier la session.')
      setLoading(false)
    })

    return () => subscription.unsubscribe()
  }, [])

  const value = useMemo(() => ({
    configured: supabaseConfigured,
    loading,
    user,
    supabase,
    error,
  }), [error, loading, user])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
