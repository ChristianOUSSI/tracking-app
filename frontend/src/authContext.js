import { createContext, useContext } from 'react'

export const AuthContext = createContext({
  configured: false,
  loading: true,
  user: null,
  supabase: null,
  error: '',
})

export function useAuth() {
  return useContext(AuthContext)
}
