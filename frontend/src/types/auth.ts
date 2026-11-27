export type UserType = {
  _id: string
  email: string
  name: string
  phone?: string
  designation?: string
  department?: string | null
  role: string
  manager?: string
  additionalDirectors?: string[]
  reportingTo?: string[]
  territories?: string[]
  status: 'active' | 'inactive' | 'invited' | 'suspended'
  timezone?: string
  createdAt?: string
  updatedAt?: string
}

export type AuthSessionType = {
  token: string
  accessToken?: string
  accessTokenExpiresAt?: string
  user: UserType
}
