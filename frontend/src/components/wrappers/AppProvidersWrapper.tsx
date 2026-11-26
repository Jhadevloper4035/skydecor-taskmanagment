import { ToastContainer } from 'react-toastify'
import 'react-toastify/dist/ReactToastify.css'
import NotificationToasts from '@/components/NotificationToasts'
import { AuthProvider } from '@/context/useAuthContext'
import { LayoutProvider } from '@/context/useLayoutContext'
import { NotificationProvider } from '@/context/useNotificationContext'
import type { ChildrenType } from '@/types/component-props'


const AppProvidersWrapper = ({ children }: ChildrenType) => {
  return (
    <AuthProvider>
      <LayoutProvider>
        <NotificationProvider>
          {children}
          <NotificationToasts />
          <ToastContainer theme="colored" />
        </NotificationProvider>
      </LayoutProvider>
    </AuthProvider>
  )
}

export default AppProvidersWrapper
