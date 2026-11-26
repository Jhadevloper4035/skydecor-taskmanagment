import { DEFAULT_PAGE_TITLE } from '@/context/constants'
import { Helmet } from 'react-helmet'
import { useNotificationStore } from '@/store/notificationStore'

const PageMetaData = ({ title }: { title: string }) => {
  const defaultTitle = DEFAULT_PAGE_TITLE
  const unreadCount = useNotificationStore((state) => state.unreadCount)
  const pageTitle = title ? title + ' | ' + defaultTitle : defaultTitle
  return (
    <Helmet>
      <title>{unreadCount > 0 ? `(${unreadCount}) ${pageTitle}` : pageTitle}</title>
    </Helmet>
  )
}

export default PageMetaData
