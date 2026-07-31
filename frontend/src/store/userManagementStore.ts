import { apiFetch } from '@/helpers/api'
import type { UserType } from '@/types/auth'
import { create } from 'zustand'
import { devtools } from 'zustand/middleware'
import { useAuthStore } from './authStore'

export type CreateUserPayload = {
  name: string
  email: string
  phone: string
  password: string
  role: UserType['role']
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
  fetchUsers: () => Promise<UserType[]>
  createUser: (payload: CreateUserPayload) => Promise<UserType>
  updateUser: (id: string, patch: Partial<UserType> & { password?: string }) => Promise<UserType>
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
      fetchUsers: async () => {
        set({ loading: true, error: undefined }, false, 'users/fetch:start')
        try {
          const res = await authedFetch<{ data: UserType[] }>('/users')
          set({ users: res.data, loading: false }, false, 'users/fetch:success')
          return res.data
        } catch (e) {
          const message = e instanceof Error ? e.message : 'Unable to load users'
          set({ loading: false, error: message }, false, 'users/fetch:error')
          throw e
        }
      },
      createUser: async (payload) => {
        set({ loading: true, error: undefined }, false, 'users/create:start')
        try {
          const res = await authedFetch<{ data: UserType }>('/users', {
            method: 'POST',
            body: JSON.stringify(payload),
          })
          set((state) => ({ users: [res.data, ...state.users], loading: false }), false, 'users/create:success')
          return res.data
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
