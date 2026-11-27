import { buildApiUrl } from '@/helpers/apiUrl'
import { withRefreshLock } from '@/helpers/refreshLock'
import type { AuthSessionType, UserType } from '@/types/auth'
import { create } from 'zustand'
import { devtools } from 'zustand/middleware'

type SetupAdminPayload = {
  name: string
  email: string
  phone: string
  password: string
  setupSecret: string
}

type AuthStore = {
  user: UserType | undefined
  token: string | undefined
  loading: boolean
  error: string | undefined
  setSession: (session: AuthSessionType) => void
  login: (identifier: string, password: string) => Promise<AuthSessionType>
  refresh: () => Promise<AuthSessionType>
  setupAdmin: (payload: SetupAdminPayload) => Promise<AuthSessionType>
  logout: () => Promise<void>
  clearSession: () => void
}

const emptyAuth = {
  user: undefined,
  token: undefined,
  loading: false,
  error: undefined,
}

let refreshPromise: Promise<AuthSessionType> | undefined
let sharedVersion = 0
let sharedSession: AuthSessionType | undefined
let signedOut = false
let channel: BroadcastChannel | undefined
try {
  if (typeof BroadcastChannel !== 'undefined') channel = new BroadcastChannel('skydecor-auth-session')
} catch {
  // Tabs can still serialize refreshes if messaging is unavailable.
}
const versionKey = 'skydecor-auth-session-version'

function publishSession(session: AuthSessionType) {
  if (!channel) return
  try {
    const stored = Number(localStorage.getItem(versionKey)) || 0
    sharedVersion = Math.max(Date.now(), stored + 1, sharedVersion + 1)
    localStorage.setItem(versionKey, String(sharedVersion))
    channel.postMessage({ version: sharedVersion, session })
  } catch {
    // Refreshes remain serialized if cross-tab storage is unavailable.
  }
}

export const useAuthStore = create<AuthStore>()(
  devtools(
    (set, get) => ({
      ...emptyAuth,
      loading: true,
      setSession: (session) => set({ user: session.user, token: session.accessToken || session.token, loading: false, error: undefined }, false, 'auth/setSession'),
      login: async (identifier, password) => {
        signedOut = false
        set({ loading: true, error: undefined }, false, 'auth/login:start')
        try {
          const response = await fetch(buildApiUrl('/auth/login'), {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ identifier, password }),
          })
          const res = await response.json().catch(() => ({}))
          if (!response.ok) throw new Error(res.error?.message || 'Login failed')
          get().setSession(res.data)
          return res.data
        } catch (e) {
          const message = e instanceof Error ? e.message : 'Login failed'
          set({ loading: false, error: message }, false, 'auth/login:error')
          throw e
        }
      },
      refresh: async () => {
        if (refreshPromise) return refreshPromise
        if (!get().token) set({ loading: true }, false, 'auth/refresh:start')
        const initialVersion = sharedVersion
        refreshPromise = (async () => {
          try {
            return await withRefreshLock(async (signal) => {
              if (signedOut) throw new Error('Please sign in again')
              if (sharedSession && sharedVersion > initialVersion) return sharedSession
              const response = await fetch(buildApiUrl('/auth/refresh'), {
                method: 'POST',
                credentials: 'include',
                signal,
              })
              const res = await response.json().catch(() => ({}))
              if (!response.ok) throw new Error(res.error?.message || 'Please sign in again')
              if (signedOut) throw new Error('Please sign in again')
              get().setSession(res.data)
              sharedSession = res.data
              publishSession(res.data)
              return res.data
            })
          } catch (e) {
            get().clearSession()
            throw e
          }
        })()

        try {
          return await refreshPromise
        } finally {
          refreshPromise = undefined
        }
      },
      setupAdmin: async (payload) => {
        set({ loading: true, error: undefined }, false, 'auth/setup:start')
        try {
          const response = await fetch(buildApiUrl('/auth/setup'), {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          })
          const res = await response.json().catch(() => ({}))
          if (!response.ok) throw new Error(res.error?.message || 'Setup failed')
          return await get().login(payload.email, payload.password)
        } catch (e) {
          const message = e instanceof Error ? e.message : 'Setup failed'
          set({ loading: false, error: message }, false, 'auth/setup:error')
          throw e
        }
      },
      clearSession: () => { sharedSession = undefined; set(emptyAuth, false, 'auth/clearSession') },
      logout: async () => {
        signedOut = true
        const token = get().token
        const sendLogout = (signal?: AbortSignal) => fetch(buildApiUrl('/auth/logout'), {
          method: 'POST',
          credentials: 'include',
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          signal,
        })
        await withRefreshLock(sendLogout).catch(() => sendLogout().catch(() => {}))
        get().clearSession()
      },
    }),
    { name: 'AuthStore' },
  ),
)

if (channel) channel.onmessage = (event: MessageEvent<{ version: number; session: AuthSessionType }>) => {
  const { version, session } = event.data || {}
  const current = useAuthStore.getState()
  if (signedOut || !Number.isSafeInteger(version) || version <= sharedVersion || !session?.user?._id || !(session.accessToken || session.token)) return
  if (current.user && current.user._id !== session.user._id) return
  if (!current.user && !refreshPromise) return
  sharedVersion = version
  sharedSession = session
  current.setSession(session)
}
