import type { MenuItemType } from '@/types/menu'

export const MENU_ITEMS: MenuItemType[] = [
  {
    key: 'general',
    label: 'GENERAL',
    isTitle: true,
  },
  {
    key: 'dashboards',
    icon: 'iconamoon:home-duotone',
    label: 'Dashboard',
    url: '/dashboard',
    roles: ['admin'],
  },
  {
    key: 'dashboard-director',
    icon: 'iconamoon:home-duotone',
    label: 'Dashboard',
    url: '/dashboard/director',
    roles: ['director'],
  },
  {
    key: 'dashboard-manager',
    icon: 'iconamoon:home-duotone',
    label: 'Dashboard',
    url: '/dashboard/manager',
    roles: ['manager'],
  },
  {
    key: 'dashboard-sales',
    icon: 'iconamoon:home-duotone',
    label: 'Dashboard',
    url: '/dashboard/sales',
    excludeRoles: ['admin', 'director', 'manager'],
  },

  {
    key: 'notifications',
    icon: 'iconamoon:notification-duotone',
    label: 'Notifications',
    url: '/notifications',
  },
  {
    key: 'notification-monitor',
    icon: 'iconamoon:shield-check-duotone',
    label: 'Notification Monitor',
    url: '/notifications/monitor',
    roles: ['superadmin'],
  },
  {
    key: 'tasks-leaderboard',
    icon: 'bx:award',
    label: 'Leaderboard',
    url: '/tasks/leaderboard',
  },

  {
    key: 'work',
    label: 'WORK',
    isTitle: true,
  },
  {
    key: 'apps-todo',
    icon: 'iconamoon:check-circle-1-duotone',
    label: 'My Todos',
    url: '/apps/todo',
  },
  {
    key: 'meeting-monitor',
    icon: 'iconamoon:calendar-1-thin',
    label: 'Meeting Monitor',
    url: '/meetings/monitor',
    roles: ['admin'],
  },
  {
    key: 'my-meetings',
    icon: 'iconamoon:calendar-1-thin',
    label: 'My Meetings',
    url: '/meetings',
    excludeRoles: ['admin'],
  },
  {
    key: 'project-management',
    icon: 'bx:folder',
    label: 'Project Management',
    children: [
      { key: 'create-project', label: 'Create Project', url: '/projects/create', parentKey: 'project-management', excludeRoles: ['admin'] },
      { key: 'create-milestone', label: 'Add Milestone', url: '/projects/milestones/create', parentKey: 'project-management', excludeRoles: ['admin'] },
      { key: 'project-tracking', label: 'Track Projects', url: '/projects', parentKey: 'project-management', excludeRoles: ['admin'] },
      { key: 'project-meetings', label: 'Project Meetings', url: '/projects/meetings', parentKey: 'project-management', excludeRoles: ['admin'] },
    ],
  },
  {
    key: 'task-management',
    icon: 'iconamoon:check-circle-1-duotone',
    label: 'Task Management',
    excludeRoles: ['admin'],
    children: [
      {
        key: 'tasks-create',
        label: 'Create Task',
        url: '/tasks/create',
        parentKey: 'task-management',
      },
      {
        key: 'tasks-all',
        label: 'All Tasks',
        url: '/tasks/all',
        parentKey: 'task-management',
        roles: ['admin', 'director'],
      },
      {
        key: 'tasks-created-by-me',
        label: 'Tasks Created by Me',
        url: '/tasks/created-by-me',
        parentKey: 'task-management',
      },
      { key: 'tasks-archived', label: 'Archived Tasks', url: '/tasks/archived', parentKey: 'task-management' },
      {
        key: 'tasks-assigned-to-me',
        label: 'Tasks Assigned to Me',
        url: '/tasks/assigned-to-me',
        parentKey: 'task-management',
        excludeRoles: ['director'],
      },
      {
        key: 'tasks-pending',
        label: 'Pending Tasks',
        url: '/tasks/pending',
        parentKey: 'task-management',
      },
      {
        key: 'tasks-approval-required',
        label: 'Approval Required',
        url: '/tasks/approval-required',
        parentKey: 'task-management',
      },
      {
        key: 'tasks-exceeded-deadline',
        label: 'Exceeded Deadline',
        url: '/tasks/exceeded-deadline',
        parentKey: 'task-management',
      },
    ],
  },
  {
    key: 'project-monitor',
    icon: 'bx:folder-open',
    label: 'Project Monitor',
    url: '/projects/monitor',
    roles: ['admin'],
  },

  {
    key: 'task-monitor',
    icon: 'iconamoon:eye-duotone',
    label: 'Task Monitor',
    url: '/tasks/all',
    roles: ['admin'],
  },

  {
    key: 'reports',
    label: 'REPORTS',
    isTitle: true,
    roles: ['director'],
  },



  {
    key: 'team-reports',
    icon: 'bx:bar-chart-alt-2',
    label: 'Team Reports',
    url: '/reports/teams',
    roles: ['director'],
  },
     {
    key: 'users',
    label: 'USERS',
    isTitle: true,
    roles: ['admin', 'superadmin', 'director', 'manager', 'team-lead'],
  },
  {
    key: 'user-management',
    icon: 'iconamoon:profile-circle-duotone',
    label: 'User Management',
    children: [
      { key: 'user-departments', label: 'Departments', url: '/departments', parentKey: 'user-management', roles: ['admin'] },
      {
        key: 'users-list',
        label: 'All Users',
        url: '/users',
        parentKey: 'user-management',
        roles: ['admin', 'director', 'manager'],
      },
      {
        key: 'all-team-hierarchy',
        label: 'All Team Hierarchy',
        url: '/users/hierarchy',
        parentKey: 'user-management',
        roles: ['admin'],
      },
      {
        key: 'team-hierarchy',
        label: 'Team Hierarchy',
        url: '/users/hierarchy',
        parentKey: 'user-management',
        roles: ['director', 'manager', 'team-lead'],
      },
      {
        key: 'users-create',
        label: 'Create User',
        url: '/users/create',
        parentKey: 'user-management',
        roles: ['admin', 'superadmin'],
      },
       {
        key: 'change-password',
        label: 'Change Password',
        url: '/pages/change-password',
        parentKey: 'user-management',
      },
      ...(import.meta.env.MODE === 'production' ? [] : [{
        key: 'users-bulk',
        label: 'Bulk Users',
        url: '/users/bulk',
        parentKey: 'user-management',
        roles: ['admin'],
      }]),
    ],
  },
]
