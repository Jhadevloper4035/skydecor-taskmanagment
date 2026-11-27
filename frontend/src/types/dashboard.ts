export type DashboardTaskGroup = {
  _id: string | null
  total: number
  open: number
  done: number
  dueToday: number
  overdue: number
  pending: number
  critical: number
  high: number
  inProgress: number
  monthTotal: number
  monthDone: number
  monthOngoing: number
  monthDelayed: number
  monthPending: number
  onTime: number
  late: number
  monthOnTime: number
  monthLate: number
  escalations: number
  highOrCritical: number
}

export type DashboardTaskSummary<T> = {
  assignees: DashboardTaskGroup[]
  statuses: { _id: string; count: number }[]
  priorityTasks: T[]
  criticalTasks: T[]
  criticalTotal: number
  myCriticalTasks: T[]
  myCriticalTotal: number
  escalations: T[]
  decisions: T[]
  decisionTotal: number
}
