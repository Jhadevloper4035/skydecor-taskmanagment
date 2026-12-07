import { Navigate, Route, Routes, useLocation, type RouteProps } from 'react-router-dom'

import AuthLayout from '@/layouts/AuthLayout'
import { useAuthContext } from '@/context/useAuthContext'
import { appRoutes, authRoutes } from '@/routes/index'
import AdminLayout from '@/layouts/AdminLayout'
import { dashboardPath } from '@/helpers/dashboardPath'

const publicPaths = ['/auth/sign-in', '/auth/setup-admin', '/auth/setup-superadmin', '/auth/reset-pass', '/auth/reset-pass-2']
const passwordResetPaths = ['/auth/reset-pass', '/auth/reset-pass-2']

const AppRouter = (props: RouteProps) => {
  const { isAuthenticated, loading, user } = useAuthContext()
  const location = useLocation()
  const redirectTo = encodeURIComponent(`${location.pathname}${location.search}`)
  const publicRoutes = authRoutes.filter((route) => route.path && publicPaths.includes(route.path))

  return (
    <Routes>
      {publicRoutes.map((route, idx) => (
        <Route
          key={idx + route.name}
          path={route.path}
          element={isAuthenticated && !passwordResetPaths.includes(route.path || '') ? <Navigate to={dashboardPath(user?.role)} replace /> : <AuthLayout {...props}>{route.element}</AuthLayout>}
        />
      ))}

      {(appRoutes || []).map((route, idx) => (
        <Route
          key={idx + route.name}
          path={route.path}
          element={
            loading ? null : !isAuthenticated ? (
              <Navigate to={{ pathname: '/auth/sign-in', search: `?redirectTo=${redirectTo}` }} replace />
            ) : !route.roles || (user?.role && (route.roles.includes(user.role) || (user.role === 'superadmin' && route.roles.includes('admin')))) ? (
              <AdminLayout {...props}>{route.element}</AdminLayout>
            ) : (
              <Navigate to={dashboardPath(user?.role)} replace />
            )
          }
        />
      ))}
    </Routes>
  )
}

export default AppRouter
