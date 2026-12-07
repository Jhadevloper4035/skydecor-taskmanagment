import { lazy } from 'react'
import { Navigate, type RouteProps } from 'react-router-dom'
import { useAuthStore } from '@/store/authStore'
import type { UserType } from '@/types/auth'
import { dashboardPath } from '@/helpers/dashboardPath'

// Dashboard Routes
const Analytics = lazy(() => import('@/app/(admin)/dashboard/analytics/page'))
const Sales = lazy(() => import('@/app/(admin)/dashboard/sales/page'))
const Users = lazy(() => import('@/app/(admin)/users/page'))
const CreateUser = lazy(() => import('@/app/(admin)/users/create/page'))
const BulkUsers = lazy(() => import('@/app/(admin)/users/bulk/page'))
const ManagerTeam = lazy(() => import('@/app/(admin)/users/managers/[managerId]/page'))
const TeamHierarchy = lazy(() => import('@/app/(admin)/users/hierarchy/page'))
const CreateTask = lazy(() => import('@/app/(admin)/tasks/create/page'))
const TaskDetail = lazy(() => import('@/app/(admin)/tasks/[taskId]/page'))
const UpdateTask = lazy(() => import('@/app/(admin)/tasks/[taskId]/edit/page'))
const ProjectConfiguration = lazy(() => import('@/app/(admin)/projects/page'))
const ProjectList = lazy(() => import('@/app/(admin)/projects/list/page'))
const ProjectMeetingsPage = lazy(() => import('@/app/(admin)/projects/meetings/page'))
const CreateProject = lazy(() => import('@/app/(admin)/projects/create/page'))
const CreateMilestone = lazy(() => import('@/app/(admin)/projects/milestones/create/page'))
const Departments = lazy(() => import('@/app/(admin)/departments/page'))

// Apps Routes
const Schedule = lazy(() => import('@/app/(admin)/calendar/schedule/page'))
const Todo = lazy(() => import('@/app/(admin)/apps/todo/page'))
const NotificationsPage = lazy(() => import('@/app/(admin)/notifications/page'))
const NotificationMonitor = lazy(() => import('@/app/(admin)/notifications/monitor/page'))
const MeetingMonitor = lazy(() => import('@/app/(admin)/meetings/monitor/page'))
const MyMeetings = lazy(() => import('@/app/(admin)/meetings/page'))
const UpcomingProjectMeetings = lazy(() => import('@/app/(admin)/meetings/upcoming'))
const TeamReports = lazy(() => import('@/app/(admin)/reports/teams/page'))
const TaskLeaderboard = lazy(() => import('@/app/(admin)/tasks/leaderboard/page'))
const ArchivedTasks = lazy(() => import('@/app/(admin)/tasks/archived/page'))

// Pages Routes
const Profile = lazy(() => import('@/app/(admin)/pages/profile/page'))
const ChangePassword = lazy(() => import('@/app/(admin)/pages/change-password/page'))
const ComingSoon = lazy(() => import('@/app/(other)/coming-soon/page'))
const Maintenance = lazy(() => import('@/app/(other)/maintenance/page'))

// Base UI Routes

// Advanced UI Routes

// Charts and Maps Routes

// Forms Routes

// Form Routes

// Icon Routes

// Not Found Routes
const NotFound = lazy(() => import('@/app/(other)/(error-pages)/error-404/page'))
const NotFound2 = lazy(() => import('@/app/(other)/(error-pages)/error-404-2/page'))

// Auth Routes
const AuthSignIn = lazy(() => import('@/app/(other)/auth/sign-in/page'))
const AuthSignIn2 = lazy(() => import('@/app/(other)/auth/sign-in-2/page'))
const AuthSignUp = lazy(() => import('@/app/(other)/auth/sign-up/page'))
const AuthSignUp2 = lazy(() => import('@/app/(other)/auth/sign-up-2/page'))
const SetupAdmin = lazy(() => import('@/app/(other)/auth/setup-superadmin/page'))
const ResetPassword = lazy(() => import('@/app/(other)/auth/reset-pass/page'))
const ResetPassword2 = lazy(() => import('@/app/(other)/auth/reset-pass-2/page'))
const LockScreen = lazy(() => import('@/app/(other)/auth/lock-screen/page'))
const LockScreen2 = lazy(() => import('@/app/(other)/auth/lock-screen-2/page'))

const DashboardRedirect = () => {
  const role = useAuthStore((state) => state.user?.role)
  return <Navigate to={dashboardPath(role)} replace />
}

const CreateProjectRoute = () => {
  const role = useAuthStore((state) => state.user?.role)
  return ['admin', 'superadmin'].includes(role || '') ? <Navigate to={dashboardPath(role)} replace /> : <CreateProject />
}

const CreateMilestoneRoute = () => {
  const role = useAuthStore((state) => state.user?.role)
  return ['admin', 'superadmin'].includes(role || '') ? <Navigate to="/projects" replace /> : <CreateMilestone />
}

const ApprovalQueueRoute = () => {
  const role = useAuthStore((state) => state.user?.role)
  return ['admin', 'superadmin'].includes(role || '') ? <Navigate to={dashboardPath(role)} replace /> : <Schedule />
}

const CreateTaskRoute = () => {
  const role = useAuthStore((state) => state.user?.role)
  return ['admin', 'superadmin'].includes(role || '') ? <Navigate to={dashboardPath(role)} replace /> : <CreateTask />
}

const UpdateTaskRoute = () => {
  const role = useAuthStore((state) => state.user?.role)
  return ['admin', 'superadmin'].includes(role || '') ? <Navigate to={dashboardPath(role)} replace /> : <UpdateTask />
}

const PersonalDashboard = () => {
  const role = useAuthStore((state) => state.user?.role)
  return ['admin', 'superadmin', 'director', 'manager'].includes(role || '') ? <Navigate to={dashboardPath(role)} replace /> : <Sales />
}

export type RoutesProps = {
  path: RouteProps['path']
  name: string
  element: RouteProps['element']
  roles?: UserType['role'][]
  exact?: boolean
}


const initialRoutes: RoutesProps[] = [
  {
    path: '/',
    name: 'root',
    element: <DashboardRedirect />,
  },
  {
    path: '*',
    name: 'not-found',
    element: <NotFound />,
  },
]

const generalRoutes: RoutesProps[] = [
  {
    path: '/dashboard',
    name: 'Admin Dashboard',
    element: <Analytics />,
    roles: ['admin'],
  },
  {
    path: '/dashboard/analytics',
    name: 'Legacy Admin Dashboard',
    element: <Navigate to="/dashboard" replace />,
    roles: ['admin'],
  },
  {
    path: '/dashboard/finance',
    name: 'Finance',
    element: <Navigate to="/dashboard" replace />,
    roles: ['admin'],
  },
  {
    path: '/dashboard/director',
    name: 'Director Dashboard',
    element: <Sales />,
    roles: ['director'],
  },
  {
    path: '/dashboard/manager',
    name: 'Manager Dashboard',
    element: <Sales />,
    roles: ['manager'],
  },
  {
    path: '/dashboard/sales',
    name: 'Personal Dashboard',
    element: <PersonalDashboard />,
  },
  {
    path: '/users',
    name: 'Users',
    element: <Users />,
    roles: ['admin', 'director', 'manager'],
  },
  {
    path: '/users/create',
    name: 'Create User',
    element: <CreateUser />,
    roles: ['admin', 'superadmin'],
  },
  { path: '/users/:userId/edit', name: 'Edit User', element: <CreateUser />, roles: ['admin'] },
  { path: '/users/bulk', name: 'Bulk Users', element: import.meta.env.MODE === 'production' ? <Navigate to="/users" replace /> : <BulkUsers />, roles: ['admin'] },
  { path: '/users/superadmin', name: 'Users', element: <Navigate to="/users" replace />, roles: ['admin'] },
  {
    name: 'Change Password',
    path: '/pages/change-password',
    element: <ChangePassword />,
  },
  {
    path: '/users/managers',
    name: 'All Managers',
    element: <Navigate to="/users?role=manager" replace />,
    roles: ['admin'],
  },
  {
    path: '/users/managers/:managerId',
    name: 'Manager Team',
    element: <ManagerTeam />,
    roles: ['admin'],
  },
  {
    path: '/users/team-leads',
    name: 'All Team Leads',
    element: <Navigate to="/users?role=team-lead" replace />,
    roles: ['admin'],
  },
  {
    path: '/users/hierarchy',
    name: 'Team Hierarchy',
    element: <TeamHierarchy />,
    roles: ['admin', 'director', 'manager', 'team-lead'],
  },
  {
    path: '/reports/teams',
    name: 'Team Reports',
    element: <TeamReports />,
    roles: ['director'],
  },
  {
    path: '/projects',
    name: 'Project Tracking',
    element: <ProjectList />,
  },
  {
    path: '/projects/monitor',
    name: 'Project Monitor',
    element: <ProjectList />,
    roles: ['admin'],
  },
  {
    path: '/projects/meetings',
    name: 'Project Meetings',
    element: <ProjectMeetingsPage />,
  },
  {
    path: '/projects/:projectId',
    name: 'Project Details',
    element: <ProjectConfiguration />,
  },
  {
    path: '/projects/milestones/create',
    name: 'Add Milestone',
    element: <CreateMilestoneRoute />,
  },
  {
    path: '/projects/create',
    name: 'Create Project',
    element: <CreateProjectRoute />,
  },
  {
    path: '/departments',
    name: 'Departments',
    element: <Departments />,
    roles: ['admin'],
  },
  {
    path: '/upcoming/events-management',
    name: 'Events Management',
    element: <ComingSoon />,
    roles: ['admin'],
  },
  {
    path: '/upcoming/hr-management',
    name: 'HR Management',
    element: <ComingSoon />,
    roles: ['admin'],
  },
  {
    path: '/upcoming/seo-website',
    name: 'SEO Website',
    element: <ComingSoon />,
    roles: ['admin'],
  },
  {
    path: '/upcoming/challan-management',
    name: 'Challan Management',
    element: <ComingSoon />,
    roles: ['admin'],
  },
  {
    path: '/upcoming/sales-bill',
    name: 'Sales Bill',
    element: <ComingSoon />,
    roles: ['admin'],
  },
  {
    path: '/upcoming/purchase-bill',
    name: 'Purchase Bill',
    element: <ComingSoon />,
    roles: ['admin'],
  },
  {
    path: '/upcoming/client-management',
    name: 'Client Management',
    element: <ComingSoon />,
    roles: ['admin'],
  },
]

const appsRoutes: RoutesProps[] = [
  { name: 'Archived Tasks', path: '/tasks/archived', element: <ArchivedTasks /> },
  {
    name: 'Create Task',
    path: '/tasks/create',
    element: <CreateTaskRoute />,
  },
  {
    name: 'All Tasks',
    path: '/tasks/all',
    element: <Schedule />,
  },
  {
    name: 'Tasks Created by Me',
    path: '/tasks/created-by-me',
    element: <ApprovalQueueRoute />,
  },
  {
    name: 'Tasks Assigned to Me',
    path: '/tasks/assigned-to-me',
    element: <ApprovalQueueRoute />,
  },
  {
    name: 'Pending Tasks',
    path: '/tasks/pending',
    element: <ApprovalQueueRoute />,
  },
  {
    name: 'Approval Required',
    path: '/tasks/approval-required',
    element: <ApprovalQueueRoute />,
  },
  {
    name: 'Monthly Leaderboard',
    path: '/tasks/leaderboard',
    element: <TaskLeaderboard />,
  },
  {
    name: 'Exceeded Deadline Tasks',
    path: '/tasks/exceeded-deadline',
    element: <Schedule />,
  },
  {
    name: 'Task Detail',
    path: '/tasks/:taskId',
    element: <TaskDetail />,
  },
  {
    name: 'Update Task',
    path: '/tasks/:taskId/edit',
    element: <UpdateTaskRoute />,
  },
  {
    name: 'My Todos',
    path: '/apps/todo',
    element: <Todo />,
  },
  {
    name: 'Notifications',
    path: '/notifications',
    element: <NotificationsPage />,
  },
  { name: 'Meeting Monitor', path: '/meetings/monitor', element: <MeetingMonitor />, roles: ['admin'] },
  { name: 'Notification Monitor', path: '/notifications/monitor', element: <NotificationMonitor />, roles: ['superadmin'] },
  {
    name: 'My Meetings',
    path: '/meetings',
    element: <UpcomingProjectMeetings />,
  },
  {
    name: 'Meeting Details',
    path: '/meetings/:meetingId',
    element: <MyMeetings />,
  },
]

export const authRoutes: RoutesProps[] = [
  {
    path: '/auth/sign-in',
    name: 'Sign In',
    element: <AuthSignIn />,
  },
  {
    name: 'Sign In 2',
    path: '/auth/sign-in-2',
    element: <AuthSignIn2 />,
  },
  {
    name: 'Sign Up',
    path: '/auth/sign-up',
    element: <AuthSignUp />,
  },
  {
    name: 'Sign Up 2',
    path: '/auth/sign-up-2',
    element: <AuthSignUp2 />,
  },
  {
    name: 'Setup Admin',
    path: '/auth/setup-admin',
    element: <SetupAdmin />,
  },
  { name: 'Legacy Setup', path: '/auth/setup-superadmin', element: <Navigate to="/auth/setup-admin" replace /> },
  {
    name: 'Reset Password',
    path: '/auth/reset-pass',
    element: <ResetPassword />,
  },
  {
    name: 'Reset Password 2',
    path: '/auth/reset-pass-2',
    element: <ResetPassword2 />,
  },
  {
    name: 'Lock Screen',
    path: '/auth/lock-screen',
    element: <LockScreen />,
  },
  {
    name: 'Lock Screen 2',
    path: '/auth/lock-screen-2',
    element: <LockScreen2 />,
  },
  {
    name: '404 Error',
    path: '/error-404',
    element: <NotFound />,
  },
  {
    name: 'Maintenance',
    path: '/maintenance',
    element: <Maintenance />,
  },
  {
    name: '404 Error 2',
    path: '/error-404-2',
    element: <NotFound2 />,
  },
  {
    name: 'Coming Soon',
    path: '/coming-soon',
    element: <ComingSoon />,
  },
]

export const appRoutes: RoutesProps[] = [
  ...initialRoutes,
  ...generalRoutes,
  ...appsRoutes,
  { name: 'Profile', path: '/pages/profile', element: <Profile />, roles: ['admin'] },
]
