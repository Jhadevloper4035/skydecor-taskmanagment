import { apiFetch } from '@/helpers/api'
import type { UserType } from '@/types/auth'
import { create } from 'zustand'
import { devtools } from 'zustand/middleware'
import { useAuthStore } from './authStore'

export type CreateUserPayload = {
  name: string
  email: string
  phone: string
  designation?: string
  department?: string
  role: UserType['role']
  manager?: string
  additionalDirectors?: string[]
  reportingTo?: string[]
  status: UserType['status']
  timezone: string
}

export type RoleType = {
  _id: string
  name: string
  label: string
  system?: boolean
}

type UserManagementStore = {
  users: UserType[]
  roles: RoleType[]
  loading: boolean
  error: string | undefined
  clearUsers: () => void
  fetchRoles: () => Promise<RoleType[]>
  createRole: (name: string) => Promise<RoleType>
  updateRole: (id: string, label: string) => Promise<RoleType>
  deleteRole: (id: string) => Promise<void>
  fetchUsers: () => Promise<UserType[]>
  fetchHierarchyUsers: () => Promise<UserType[]>
  createUser: (payload: CreateUserPayload) => Promise<{ data: UserType; meta: { welcomeEmailQueued: boolean } }>
  updateUser: (id: string, patch: Omit<Partial<UserType>, 'manager'> & { manager?: string | null }) => Promise<UserType>
}

const authedFetch = <T>(path: string, options: RequestInit = {}) => {
  const token = useAuthStore.getState().token
  if (!token) throw new Error('Please sign in again')
  return apiFetch<T>(path, { ...options, token })
}

export const useUserManagementStore = create<UserManagementStore>()(
  devtools(
    (set) => ({
      users: [],
      roles: [],
      loading: false,
      error: undefined,
      clearUsers: () => set({ users: [] }, false, 'users/clear'),
      fetchRoles: async () => {
        const res = await authedFetch<{ data: RoleType[] }>('/roles')
        set({ roles: res.data }, false, 'roles/fetch:success')
        return res.data
      },
      createRole: async (name) => {
        const res = await authedFetch<{ data: RoleType }>('/roles', {
          method: 'POST',
          body: JSON.stringify({ name }),
        })
        set((state) => ({ roles: state.roles.some((role) => role.name === res.data.name) ? state.roles : [...state.roles, res.data] }), false, 'roles/create:success')
        return res.data
      },
      updateRole: async (id, label) => {
        const res = await authedFetch<{ data: RoleType }>(`/roles/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ label }),
        })
        set((state) => ({ roles: state.roles.map((role) => (role._id === id ? res.data : role)) }), false, 'roles/update:success')
        return res.data
      },
      deleteRole: async (id) => {
        await authedFetch<void>(`/roles/${id}`, { method: 'DELETE' })
        set((state) => ({ roles: state.roles.filter((role) => role._id !== id) }), false, 'roles/delete:success')
      },
      fetchUsers: async () => {
        set({ loading: true, error: undefined }, false, 'users/fetch:start')
        try {
          const first = await authedFetch<{ data: UserType[]; meta?: { total: number; limit: number } }>('/users?limit=100')
          const users = [...first.data]
          if (first.meta) {
            const pages = Math.ceil(first.meta.total / first.meta.limit)
            for (let page = 2; page <= pages; page += 1) {
              const next = await authedFetch<{ data: UserType[] }>(`/users?limit=100&page=${page}`)
              users.push(...next.data)
            }
          }
          set({ users, loading: false }, false, 'users/fetch:success')
          return users
        } catch (e) {
          const message = e instanceof Error ? e.message : 'Unable to load users'
          set({ loading: false, error: message }, false, 'users/fetch:error')
          throw e
        }
      },
      fetchHierarchyUsers: async () => {
        set({ loading: true, error: undefined }, false, 'users/fetchHierarchy:start')
        try {
          const res = await authedFetch<{ data: UserType[] }>('/users/hierarchy')
          set({ users: res.data, loading: false }, false, 'users/fetchHierarchy:success')
          return res.data
        } catch (e) {
          const message = e instanceof Error ? e.message : 'Unable to load team hierarchy'
          set({ loading: false, error: message }, false, 'users/fetchHierarchy:error')
          throw e
        }
      },
      createUser: async (payload) => {
        set({ loading: true, error: undefined }, false, 'users/create:start')
        try {
          const res = await authedFetch<{ data: UserType; meta: { welcomeEmailQueued: boolean } }>('/users', {
            method: 'POST',
            body: JSON.stringify(payload),
          })
          set((state) => ({ users: [res.data, ...state.users], loading: false }), false, 'users/create:success')
          return res
        } catch (e) {
          const message = e instanceof Error ? e.message : 'Unable to create user'
          set({ loading: false, error: message }, false, 'users/create:error')
          throw e
        }
      },
      updateUser: async (id, patch) => {
        try {
          const res = await authedFetch<{ data: UserType }>(`/users/${id}`, {
            method: 'PATCH',
            body: JSON.stringify(patch),
          })
          set((state) => ({ users: state.users.map((item) => (item._id === id ? res.data : item)) }), false, 'users/update:success')
          return res.data
        } catch (e) {
          const message = e instanceof Error ? e.message : 'Unable to update user'
          set({ error: message }, false, 'users/update:error')
          throw e
        }
      },
    }),
    { name: 'UserManagementStore' },
  ),
)
