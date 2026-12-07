export function dashboardPath(role?: string) {
  if (role === 'admin' || role === 'superadmin') return '/dashboard'
  if (role === 'director') return '/dashboard/director'
  if (role === 'manager') return '/dashboard/manager'
  return '/dashboard/sales'
}
