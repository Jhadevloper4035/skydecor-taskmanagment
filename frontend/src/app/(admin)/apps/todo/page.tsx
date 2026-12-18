import { FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Badge, Button, Card, CardBody, Col, Form, Modal, Row, Table } from 'react-bootstrap'
import { Link, useLocation } from 'react-router-dom'
import { toast } from 'react-toastify'
import Swal from 'sweetalert2'

import DropzoneFormInput from '@/components/form/DropzoneFormInput'
import InfoTooltip from '@/components/InfoTooltip'
import DeleteConfirmModal from '@/components/DeleteConfirmModal'
import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import PageMetaData from '@/components/PageTitle'
import Spinner from '@/components/Spinner'
import IconifyIcon from '@/components/wrappers/IconifyIcon'
import { apiFetch } from '@/helpers/api'
import { uploadMultipartFiles } from '@/helpers/upload'
import { useAuthStore } from '@/store/authStore'
import type { UploadFileType } from '@/types/component-props'
import type { UserType } from '@/types/auth'
import { formatFileSize } from '@/utils/other'
import { taskStatusLabel } from '@/utils/taskStatus'

type TodoStatus = 'Pending' | 'In-Progress' | 'Completed'
type TaskStatus = 'Backlog' | 'To Do' | 'In Progress' | 'Review' | 'Testing' | 'Blocked' | 'Done'
type TodoPriority = 'Low' | 'Medium' | 'High' | 'Critical'

type TodoUser = Pick<UserType, '_id' | 'name' | 'email' | 'role' | 'status'> & { manager?: string | TodoUser }
type TaskAttachment = { key: string; url?: string; contentType?: string; originalName?: string; size?: number; checksum?: string; attachmentToken?: string }
type ProjectOption = { _id: string; name: string; department?: { name?: string } }

type SalesTodo = {
  _id: string
  ticketNumber?: string
  title: string
  dueDate?: string
  status: TodoStatus | TaskStatus
  priority: TodoPriority
  assignedTo?: string | TodoUser
  assignee?: string | TodoUser
  accountableOwner?: string | TodoUser
  collaborators?: Array<string | TodoUser>
  assignments?: Array<{ assignee?: string | TodoUser; previousAssignee?: string | TodoUser }>
  project?: string | ProjectOption
  createdBy?: string | TodoUser
  completedAt?: string
  createdAt?: string
  submittedForReviewAt?: string
  submittedForReviewBy?: string | TodoUser
  reviewRejections?: Array<{ comment: string; rejectedAt?: string }>
  description?: string
  acceptanceCriteria?: string
  projectEpic?: string
  labels?: string[]
  dependenciesBlockers?: string
  technicalNotes?: string
  attachments?: TaskAttachment[]
  estimate?: string
  definitionOfDone?: string
}

const emptyForm = {
  title: '',
  description: '',
  acceptanceCriteria: '',
  dueDate: '',
  status: 'Pending' as TodoStatus | TaskStatus,
  priority: 'Medium' as TodoPriority,
  assignedTo: '',
  project: '',
  projectEpic: '',
  labels: '',
  dependenciesBlockers: '',
  technicalNotes: '',
  attachments: [] as TaskAttachment[],
  estimate: '',
  definitionOfDone: '',
}
const todoStatuses = ['Pending', 'In-Progress', 'Completed']
const taskStatuses = ['Backlog', 'To Do', 'In Progress', 'Review', 'Testing', 'Blocked', 'Done']
const TASK_PAGE_SIZE = 20
const editableTaskStatuses = taskStatuses.filter((status) => status !== 'Done')
const statusVariant = (status: TodoStatus | TaskStatus) => (status === 'Completed' || status === 'Done' ? 'success' : status === 'Blocked' ? 'danger' : status === 'In-Progress' || status === 'In Progress' || status === 'Review' || status === 'Testing' ? 'warning' : 'primary')
const priorityColor = (priority: TodoPriority) => (priority === 'Critical' || priority === 'High' ? 'danger' : priority === 'Medium' ? 'warning' : 'success')
const personId = (person?: string | TodoUser) => (typeof person === 'object' ? person._id : person)
const personRole = (person?: string | TodoUser) => (typeof person === 'object' ? person.role : '')
const personObject = (person?: string | TodoUser) => (typeof person === 'object' ? person : undefined)
const personCell = (person?: TodoUser) => person ? (
  <div className="text-truncate" style={{ maxWidth: 170 }}>
    <div className="fw-medium text-truncate">{person.name}</div>
    <div className="text-muted fs-13 text-truncate">{person.email}</div>
  </div>
) : <span className="text-muted">—</span>
const taskOwner = (todo: SalesTodo) => personObject(todo.project ? todo.createdBy : todo.accountableOwner) || personObject(todo.createdBy)
const dayKey = (value: string | Date) => new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value))
const isToday = (value?: string) => Boolean(value && dayKey(value) === dayKey(new Date()))
const isOverdue = (todo: SalesTodo) => Boolean(todo.dueDate && todo.status !== 'Completed' && todo.status !== 'Done' && new Date(todo.dueDate).getTime() < Date.now() && !isToday(todo.dueDate))
const attachmentName = (file: TaskAttachment) => (file.originalName || file.key).replace(/^\.?\//, '')
const attachmentExtension = (file: TaskAttachment) => attachmentName(file).split('.').pop()?.toUpperCase() || 'FILE'

const TODO = () => {
  const { pathname } = useLocation()
  const token = useAuthStore((state) => state.token)
  const user = useAuthStore((state) => state.user)
  const [todos, setTodos] = useState<SalesTodo[]>([])
  const [taskPage, setTaskPage] = useState(1)
  const [taskTotal, setTaskTotal] = useState(0)
  const [users, setUsers] = useState<UserType[]>([])
  const [projects, setProjects] = useState<ProjectOption[]>([])
  const [form, setForm] = useState(emptyForm)
  const [editingId, setEditingId] = useState('')
  const [showTodoDetails, setShowTodoDetails] = useState(false)
  const todoTitleRef = useRef<HTMLInputElement>(null)
  const [search, setSearch] = useState('')
  const [assigneeFilter, setAssigneeFilter] = useState('')
  const [creatorFilter, setCreatorFilter] = useState('')
  const [managerFilter, setManagerFilter] = useState('')
  const [groupFilter, setGroupFilter] = useState('')
  const [projectFilter, setProjectFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [priorityFilter, setPriorityFilter] = useState('')
  const [fromDateFilter, setFromDateFilter] = useState('')
  const [toDateFilter, setToDateFilter] = useState('')
  const [loading, setLoading] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [uploadFailed, setUploadFailed] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<SalesTodo>()
  const [deleting, setDeleting] = useState(false)
  const [declineTarget, setDeclineTarget] = useState<SalesTodo>()
  const [declineComment, setDeclineComment] = useState('')
  const [reviewSavingId, setReviewSavingId] = useState('')
  const [error, setError] = useState('')
  const isTodoPage = pathname.includes('/apps/todo')
  const isAllTasksPage = pathname === '/tasks/all'
  const canAssign = !isTodoPage && ['director', 'manager', 'team-lead'].includes(user?.role || '')
  const isAdminPanel = ['admin', 'superadmin'].includes(user?.role || '')
  const isDirectorPanel = user?.role === 'director'
  const isManagerPanel = user?.role === 'manager'
  const isTeamLeadPanel = user?.role === 'team-lead'
  const isPendingPage = pathname.includes('/tasks/pending')
  const isApprovalRequiredPage = pathname.includes('/tasks/approval-required')
  const isExceededDeadlinePage = pathname.includes('/tasks/exceeded-deadline')
  const isCreatedByMePage = pathname.includes('/tasks/created-by-me')
  const isAssignedToMePage = pathname.includes('/tasks/assigned-to-me')
  const isCreatePage = pathname.includes('/tasks/create')
  const itemName = isTodoPage ? 'Todo' : 'Task'
  const pageTitle = isTodoPage ? 'My Todos' : isCreatePage ? 'Create Task' : isApprovalRequiredPage ? 'Approval Required' : isExceededDeadlinePage ? 'Exceeded Deadline Tasks' : isPendingPage ? 'Pending Tasks' : isCreatedByMePage ? 'Tasks Created by Me' : isAssignedToMePage ? 'Tasks Assigned to Me' : isAdminPanel ? 'Task Monitor' : isDirectorPanel ? 'Director Task Panel' : isManagerPanel ? 'Manager Panel' : isTeamLeadPanel ? 'Team Lead Panel' : 'My Tasks'
  const panelDescription = isApprovalRequiredPage ? 'Submitted tasks waiting for your approval or decline decision.' : isCreatedByMePage ? 'Tasks you created, including work assigned across the reporting ladder.' : isAssignedToMePage ? 'Tasks currently assigned to you.' : isAdminPanel ? 'All tasks across managers, team leads, and team members' : isDirectorPanel ? 'All tasks across your reporting hierarchy and department teams' : isManagerPanel ? 'Your work and tasks across all of your team leads and members' : isTeamLeadPanel ? 'Your work and tasks assigned to your team members' : 'Tasks assigned to you'
  const apiPath = isTodoPage ? '/todos' : '/tasks'
  const listQuery = new URLSearchParams()
  if (isAllTasksPage) {
    listQuery.set('page', String(taskPage))
    listQuery.set('limit', String(TASK_PAGE_SIZE))
    if (statusFilter) listQuery.set('status', statusFilter)
  }
  if (isCreatedByMePage) listQuery.set('createdBy', 'me')
  if (isAssignedToMePage) listQuery.set('assignedTo', 'me')
  if (isExceededDeadlinePage && !isTodoPage) listQuery.set('deadline', 'exceeded')
  if (isPendingPage && !isTodoPage) listQuery.set('status', 'To Do')
  const listPath = isApprovalRequiredPage ? '/tasks/reviews' : `${apiPath}${listQuery.size ? `?${listQuery.toString()}` : ''}`
  const resetForm = () => {
    setForm({ ...emptyForm, status: isTodoPage ? 'Pending' : 'To Do' })
    setShowTodoDetails(false)
    setUploadFailed(false)
    setUploadProgress(0)
  }
  const focusTodoComposer = () => {
    setEditingId('')
    resetForm()
    todoTitleRef.current?.focus()
  }
  const groups = useMemo(() => [...new Set(users.map((person) => person.role).filter(Boolean))].sort(), [users])
  const taskAssignees = useMemo(
    () => users.filter((person) => {
      if (isAdminPanel) return person.role !== 'admin'
      if (isDirectorPanel) return person.role === 'manager'
      if (isManagerPanel) return person.role === 'team-lead'
      return isTeamLeadPanel && !['admin', 'director', 'manager', 'team-lead'].includes(person.role)
    }),
    [isAdminPanel, isDirectorPanel, isManagerPanel, isTeamLeadPanel, users],
  )
  const managers = useMemo(() => users.filter((person) => person.role === 'manager'), [users])
  const selectedManagerTeam = useMemo(() => {
    if (!managerFilter) return undefined

    const teamLeadIds = users.filter((person) => person.manager === managerFilter && person.role === 'team-lead').map((person) => person._id)
    const teamMemberIds = users.filter((person) => teamLeadIds.includes(person.manager || '')).map((person) => person._id)
    return new Set([managerFilter, ...teamLeadIds, ...teamMemberIds])
  }, [managerFilter, users])

  const load = async () => {
    if (!token) return
    setLoading(true)
    setError('')
    try {
      const [todoRes, userRes, projectRes] = await Promise.all([
        apiFetch<{ data: SalesTodo[]; meta?: { total: number } }>(listPath, { token }),
        canAssign
          ? apiFetch<{ data: UserType[] }>(isDirectorPanel ? '/users/hierarchy' : '/tasks/assignees', { token })
          : Promise.resolve({ data: [] }),
        canAssign ? apiFetch<{ data: ProjectOption[] }>('/projects', { token }) : Promise.resolve({ data: [] }),
      ])
      setTodos(todoRes.data)
      if (isAllTasksPage) setTaskTotal(todoRes.meta?.total ?? 0)
      if (isAllTasksPage && isAdminPanel) {
        const people = new Map<string, UserType>()
        const taskProjects = new Map<string, ProjectOption>()
        for (const task of todoRes.data) {
          for (const participant of [task.createdBy, task.assignee]) {
            let person = personObject(participant)
            while (person && !people.has(person._id)) {
              people.set(person._id, { ...person, manager: personId(person.manager) } as UserType)
              person = personObject(person.manager)
            }
          }
          if (task.project && typeof task.project === 'object') taskProjects.set(task.project._id, task.project)
        }
        setUsers([...people.values()])
        setProjects([...taskProjects.values()])
      } else {
        setUsers(userRes.data)
        setProjects(projectRes.data)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : `Unable to load ${itemName.toLowerCase()}s`)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [apiPath, canAssign, isAdminPanel, isAllTasksPage, isApprovalRequiredPage, isAssignedToMePage, isCreatedByMePage, isDirectorPanel, isExceededDeadlinePage, isPendingPage, isTodoPage, itemName, listPath, token])

  const visibleTodos = useMemo(() => {
    const query = search.toLowerCase().trim()
    return todos.filter(
      (todo) => {
        const dueDate = todo.dueDate?.slice(0, 10) || ''
        const assigneeId = String(personId(todo.assignee || todo.assignedTo) || '')
        const creatorId = String(personId(todo.createdBy) || '')
        const projectId = typeof todo.project === 'object' ? todo.project._id : todo.project || ''
        const creator = personObject(todo.createdBy)
        const projectName = typeof todo.project === 'object' ? todo.project.name : ''

        return (
          (!isTodoPage || personId(todo.assignedTo) === user?._id) &&
          (!isCreatedByMePage || personId(todo.createdBy) === user?._id) &&
          (!isAssignedToMePage || personId(todo.assignee || todo.assignedTo) === user?._id) &&
          (!isPendingPage || (isTodoPage ? todo.status === 'Pending' : todo.status === 'To Do')) &&
          (!isExceededDeadlinePage || isOverdue(todo)) &&
          (!selectedManagerTeam || selectedManagerTeam.has(assigneeId)) &&
          (!creatorFilter || creatorId === creatorFilter) &&
          (!projectFilter || projectId === projectFilter) &&
          (!assigneeFilter || personId(todo.assignee || todo.assignedTo) === assigneeFilter) &&
          (!groupFilter || personRole(todo.assignee || todo.assignedTo) === groupFilter) &&
          (!statusFilter || todo.status === statusFilter) &&
          (!priorityFilter || todo.priority === priorityFilter) &&
          (!fromDateFilter || (dueDate && dueDate >= fromDateFilter)) &&
          (!toDateFilter || (dueDate && dueDate <= toDateFilter)) &&
          (!query || todo.title.toLowerCase().includes(query) || todo.ticketNumber?.toLowerCase().includes(query) || creator?.name.toLowerCase().includes(query) || projectName.toLowerCase().includes(query))
        )
      },
    )
  }, [assigneeFilter, creatorFilter, fromDateFilter, groupFilter, isAssignedToMePage, isCreatedByMePage, isExceededDeadlinePage, isPendingPage, isTodoPage, priorityFilter, projectFilter, search, selectedManagerTeam, statusFilter, toDateFilter, todos, user?._id])
  const completedTodos = visibleTodos.filter((todo) => todo.status === 'Completed' || todo.status === 'Done')
  const openTodos = visibleTodos.filter((todo) => todo.status !== 'Completed' && todo.status !== 'Done')
  const overdueTodos = visibleTodos.filter(isOverdue)
  const todayLabel = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date())
  const filtersActive = [search, creatorFilter, assigneeFilter, managerFilter, groupFilter, projectFilter, statusFilter, priorityFilter, fromDateFilter, toDateFilter].some(Boolean)
  const clearFilters = () => {
    setSearch('')
    setCreatorFilter('')
    setAssigneeFilter('')
    setManagerFilter('')
    setGroupFilter('')
    setProjectFilter('')
    setStatusFilter('')
    if (isAllTasksPage) setTaskPage(1)
    setPriorityFilter('')
    setFromDateFilter('')
    setToDateFilter('')
  }
  const canEditTask = (todo: SalesTodo) => !isAdminPanel && [todo.createdBy, todo.accountableOwner]
    .some((person) => personId(person) === user?._id)
  const canReassignTask = (todo: SalesTodo) => canEditTask(todo) || personId(todo.assignee) === user?._id
  const panelStats = isAdminPanel || isDirectorPanel
    ? [
        { label: 'Managers', value: managers.filter((manager) => isDirectorPanel ? manager.manager === user?._id || manager.additionalDirectors?.includes(user?._id || '') : true).length, variant: 'primary' },
        { label: 'Team Leads', value: users.filter((person) => person.role === 'team-lead').length, variant: 'info' },
        { label: 'Open Tasks', value: openTodos.length, variant: 'warning' },
        { label: 'Exceeded Deadline', value: overdueTodos.length, variant: overdueTodos.length ? 'danger' : 'success' },
      ]
    : [
        { label: isManagerPanel ? 'Team Leads' : isTeamLeadPanel ? 'Team Members' : 'Visible Tasks', value: isManagerPanel || isTeamLeadPanel ? users.length : visibleTodos.length, variant: 'primary' },
        { label: 'Open Tasks', value: openTodos.length, variant: 'warning' },
        { label: 'Exceeded Deadline', value: overdueTodos.length, variant: overdueTodos.length ? 'danger' : 'success' },
        { label: 'Completed', value: completedTodos.length, variant: 'success' },
      ]
  const uploadFiles = async (files: UploadFileType[]) => {
    if (!token || !files.length) return
    setUploading(true)
    setUploadProgress(0)
    setUploadFailed(false)
    setError('')
    try {
      const attachments = await uploadMultipartFiles<TaskAttachment>(files, token, setUploadProgress)
      setForm((value) => ({ ...value, attachments: [...value.attachments, ...attachments] }))
    } catch (e) {
      setUploadFailed(true)
      toast.error(e instanceof Error ? e.message : 'Unable to upload attachments')
    } finally {
      setUploading(false)
    }
  }

  const saveTask = async (event: FormEvent) => {
    event.preventDefault()
    if (!token || !form.title.trim()) return
    if (uploading) {
      toast.error('Please wait until attachments finish uploading before saving the task.')
      return
    }
    if (uploadFailed) {
      toast.error('Attachment upload failed. Please upload the file again before saving the task.')
      return
    }
    setError('')

    try {
      const payload = isTodoPage ? {
        title: form.title,
        dueDate: form.dueDate || undefined,
        status: todoStatuses.includes(form.status) ? form.status : 'Pending',
        priority: form.priority,
        assignedTo: canAssign ? form.assignedTo : user?._id,
        attachments: form.attachments,
      } : {
        title: form.title,
        description: form.description,
        acceptanceCriteria: form.acceptanceCriteria,
        ...(canAssign ? { assignee: form.assignedTo } : {}),
        priority: form.priority,
        status: form.status,
        dueDate: form.dueDate || undefined,
        projectEpic: form.projectEpic,
        project: form.project,
        labels: form.labels,
        dependenciesBlockers: form.dependenciesBlockers,
        technicalNotes: form.technicalNotes,
        attachments: form.attachments,
        estimate: form.estimate,
        definitionOfDone: form.definitionOfDone,
      }
      const res = await apiFetch<{ data: SalesTodo }>(editingId ? `${apiPath}/${editingId}` : apiPath, {
        method: editingId ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
        token,
      })
      setTodos((items) => (editingId ? items.map((item) => (item._id === editingId ? res.data : item)) : [res.data, ...items]))
      toast.success(`${itemName} ${editingId ? 'updated' : 'created'} successfully`)
      resetForm()
      setEditingId('')
    } catch (e) {
      const message = e instanceof Error ? e.message : `Unable to save ${itemName.toLowerCase()}`
      toast.error(message)
    }
  }

  const editTask = (todo: SalesTodo) => {
    setEditingId(todo._id)
    if (isTodoPage) setShowTodoDetails(true)
    setForm({
      title: todo.title,
      description: todo.description || '',
      acceptanceCriteria: todo.acceptanceCriteria || '',
      dueDate: todo.dueDate ? todo.dueDate.slice(0, 10) : '',
      status: todo.status,
      priority: todo.priority,
      assignedTo: personId(todo.assignee || todo.assignedTo) || '',
      project: typeof todo.project === 'object' ? todo.project._id : todo.project || '',
      projectEpic: todo.projectEpic || '',
      labels: todo.labels?.join(', ') || '',
      dependenciesBlockers: todo.dependenciesBlockers || '',
      technicalNotes: todo.technicalNotes || '',
      attachments: todo.attachments || [],
      estimate: todo.estimate || '',
      definitionOfDone: todo.definitionOfDone || '',
    })
  }

  const deleteTask = async (target = deleteTarget) => {
    if (!token || !target) return

    setDeleting(true)
    try {
      await apiFetch(`${apiPath}/${target._id}`, { method: 'DELETE', token })
      setTodos((items) => items.filter((item) => item._id !== target._id))
      setDeleteTarget(undefined)
      toast.success(isTodoPage ? 'Todo deleted' : 'Task archived')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : `Unable to delete ${itemName.toLowerCase()}`)
    } finally {
      setDeleting(false)
    }
  }

  const confirmTaskDeletion = async (todo: SalesTodo) => {
    const result = await Swal.fire({
      title: 'Delete task?',
      text: 'This task will be removed from your active list. Its history will be retained.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#dc3545',
      confirmButtonText: 'Yes, delete task',
      cancelButtonText: 'Cancel',
    })
    if (result.isConfirmed) await deleteTask(todo)
  }

  const patchTask = async (todo: SalesTodo, patch: Partial<SalesTodo>) => {
    if (!token) return
    try {
      const res = await apiFetch<{ data: SalesTodo }>(`${apiPath}/${todo._id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
        token,
      })
      setTodos((items) => items.map((item) => (item._id === todo._id ? res.data : item)))
      return true
    } catch (e) {
      toast.error(e instanceof Error ? e.message : `Unable to update ${itemName.toLowerCase()}`)
      return false
    }
  }

  const updateStatus = async (todo: SalesTodo, status: TodoStatus | TaskStatus) => {
    const updated = await patchTask(todo, { status: isTodoPage ? status : status === 'Completed' ? 'Done' : status === 'Pending' ? 'To Do' : status })
    if (updated) {
      toast.success(`${itemName} status updated`)
    }
  }

  const reassignTask = async (todo: SalesTodo, assignee: string) => {
    const updated = await patchTask(todo, { assignee })
    if (updated) {
      toast.success(`${itemName} reassigned`)
    }
  }

  const approveTask = async (todo: SalesTodo) => {
    if (!token) return
    setReviewSavingId(todo._id)
    try {
      await apiFetch(`/tasks/${todo._id}`, { method: 'PATCH', token, body: JSON.stringify({ status: 'Done' }) })
      setTodos((items) => items.filter((item) => item._id !== todo._id))
      toast.success('Task approved')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Unable to approve task')
    } finally {
      setReviewSavingId('')
    }
  }

  const declineTask = async (event: FormEvent) => {
    event.preventDefault()
    if (!token || !declineTarget || !declineComment.trim()) return
    setReviewSavingId(declineTarget._id)
    try {
      await apiFetch(`/tasks/${declineTarget._id}/reject`, { method: 'POST', token, body: JSON.stringify({ comment: declineComment.trim() }) })
      setTodos((items) => items.filter((item) => item._id !== declineTarget._id))
      setDeclineTarget(undefined)
      setDeclineComment('')
      toast.success('Task declined with review note')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Unable to decline task')
    } finally {
      setReviewSavingId('')
    }
  }

  return (
    <>
      <PageBreadcrumb subName={isTodoPage ? 'My Todos' : 'Task Management'} title={pageTitle} />
      <PageMetaData title={pageTitle} />
      <div className={isTodoPage ? 'todo-workspace' : undefined}>
      {isTodoPage && (
        <section className="todo-overview mb-4">
          <div>
            <h1 className="mb-1">My Day</h1>
            <p className="mb-0">{todayLabel}</p>
          </div>
        </section>
      )}
      {!isTodoPage && (
        <Row className="g-3 mb-3">
          {panelStats.map((item) => (
            <Col key={item.label} sm={6} xl={3}>
              <Card className="h-100 border-0 shadow-sm">
                <CardBody className="py-3 d-flex align-items-center justify-content-between">
                  <div><div className="text-muted fs-13">{item.label}</div><h3 className="mb-0 mt-1">{item.value}</h3></div>
                  <span className={`avatar-md rounded-circle bg-${item.variant} bg-opacity-10 text-${item.variant} d-inline-flex align-items-center justify-content-center`}>
                    <IconifyIcon icon="bx:task" className="fs-20" />
                  </span>
                </CardBody>
              </Card>
            </Col>
          ))}
        </Row>
      )}
      <Row className={isTodoPage ? 'todo-composer-section' : undefined}>
        <Col>
          {(isTodoPage || editingId) && (
            <Card className={isTodoPage ? 'todo-composer-card border-0' : undefined}>
              <CardBody>
                <Row>
                  <Col xl={12}>
                  {!isTodoPage && (
                    <div className="d-grid mb-3">
                      <Button type="button" onClick={() => {
                        setEditingId('')
                        resetForm()
                      }}>
                        <IconifyIcon icon="bx:plus" className="fs-18 me-2" />
                        Add New {itemName}
                      </Button>
                    </div>
                  )}
                  <div id="external-events">
                    <Form onSubmit={saveTask} className={isTodoPage ? `todo-composer-form ${showTodoDetails ? 'has-details' : 'is-minimal'}` : 'row g-3'}>
                      <Form.Group className={isTodoPage ? 'todo-composer-field todo-composer-title' : 'col-lg-6'}>
                        <Form.Label className={isTodoPage ? 'visually-hidden' : 'fw-medium'}>{itemName} Title</Form.Label>
                        <Form.Control ref={isTodoPage ? todoTitleRef : undefined} required value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder={isTodoPage ? 'Add a task' : `Write ${itemName.toLowerCase()} title`} />
                      </Form.Group>
                      {canAssign && (
                        <Form.Group className="col-lg-6">
                          <Form.Label>Assign to</Form.Label>
                          <Form.Select required value={form.assignedTo} onChange={(event) => setForm({ ...form, assignedTo: event.target.value })}>
                            <option value="">Select assignee</option>
                            {taskAssignees.map((person) => (
                              <option key={person._id} value={person._id}>
                                {person.name} ({person.role})
                              </option>
                            ))}
                          </Form.Select>
                        </Form.Group>
                      )}
                      {!isTodoPage && (
                        <>
                          <Form.Group className="col-lg-6">
                            <Form.Label>Scope of work</Form.Label>
                            <Form.Control as="textarea" rows={3} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
                          </Form.Group>
                          <Form.Group className="col-lg-6">
                            <Form.Label>Acceptance criteria</Form.Label>
                            <Form.Control as="textarea" rows={3} value={form.acceptanceCriteria} onChange={(event) => setForm({ ...form, acceptanceCriteria: event.target.value })} />
                          </Form.Group>
                        </>
                      )}
                      {(!isTodoPage || showTodoDetails) && (
                        <>
                          <Form.Group className={isTodoPage ? 'todo-composer-field' : 'col-lg-3 col-md-6'}>
                            <Form.Label>Deadline</Form.Label>
                            <Form.Control type="date" value={form.dueDate} onChange={(event) => setForm({ ...form, dueDate: event.target.value })} />
                          </Form.Group>
                          <Form.Group className={isTodoPage ? 'todo-composer-field' : 'col-lg-3 col-md-6'}>
                            <Form.Label>Status</Form.Label>
                            <Form.Select value={isTodoPage || taskStatuses.includes(form.status) ? form.status : 'To Do'} onChange={(event) => setForm({ ...form, status: event.target.value as TodoStatus | TaskStatus })}>
                              {(isTodoPage ? todoStatuses : [...editableTaskStatuses, ...(form.status === 'Done' ? ['Done'] : [])]).map((status) => (
                                <option key={status}>{status}</option>
                              ))}
                            </Form.Select>
                          </Form.Group>
                          <Form.Group className={isTodoPage ? 'todo-composer-field' : 'col-lg-3 col-md-6'}>
                            <Form.Label>Priority</Form.Label>
                            <Form.Select value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value as TodoPriority })}>
                              <option>Low</option>
                              <option>Medium</option>
                              <option>High</option>
                              {!isTodoPage && <option>Critical</option>}
                            </Form.Select>
                          </Form.Group>
                        </>
                      )}
                      {!isTodoPage && (
                        <>
                          <Form.Group className="col-lg-3 col-md-6">
                            <Form.Label>Project</Form.Label>
                            <Form.Select value={form.project} onChange={(event) => setForm({ ...form, project: event.target.value })}>
                              <option value="">No project</option>
                              {projects.map((project) => <option value={project._id} key={project._id}>{project.name}{project.department?.name ? ` · ${project.department.name}` : ''}</option>)}
                            </Form.Select>
                          </Form.Group>
                          <Form.Group className="col-lg-4">
                            <Form.Label>Labels</Form.Label>
                            <Form.Control value={form.labels} onChange={(event) => setForm({ ...form, labels: event.target.value })} placeholder="backend, bug, security" />
                          </Form.Group>
                          <Form.Group className="col-lg-4">
                            <Form.Label>Time needed</Form.Label>
                            <Form.Control value={form.estimate} onChange={(event) => setForm({ ...form, estimate: event.target.value })} placeholder="5 points" />
                          </Form.Group>
                          <Form.Group className="col-lg-4">
                            <Form.Label>Dependencies or blockers</Form.Label>
                            <Form.Control as="textarea" rows={2} value={form.dependenciesBlockers} onChange={(event) => setForm({ ...form, dependenciesBlockers: event.target.value })} />
                          </Form.Group>
                          <Form.Group className="col-lg-4">
                            <Form.Label>Work notes</Form.Label>
                            <Form.Control as="textarea" rows={2} value={form.technicalNotes} onChange={(event) => setForm({ ...form, technicalNotes: event.target.value })} />
                          </Form.Group>
                          <Form.Group className="col-lg-4">
                            <Form.Label>Definition of done</Form.Label>
                            <Form.Control as="textarea" rows={2} value={form.definitionOfDone} onChange={(event) => setForm({ ...form, definitionOfDone: event.target.value })} />
                          </Form.Group>
                          <Form.Group className="col-12">
                            <DropzoneFormInput
                              label="Attachments"
                              labelClassName="form-label"
                              iconProps={{ icon: 'bx:cloud-upload', height: 34, width: 34 }}
                              text="Drag & drop files here, or browse"
                              helpText={<span className="text-muted fs-13">PDF, Word, Excel, CSV, TXT, JPG, PNG, WebP. Up to 5 files.</span>}
                              showPreview={false}
                              onFileUpload={uploadFiles}
                            />
                            {uploading && (
                              <div className="text-muted fs-13 mt-2">
                                <div className="d-flex align-items-center gap-2 mb-1">
                                  <Spinner className="spinner-border-sm" tag="span" />
                                  <span>{uploadProgress === 100 ? 'Scanning and saving attachment...' : `Uploading attachment... ${uploadProgress}%`}</span>
                                </div>
                                <div className="progress" style={{ height: 6 }}>
                                  <div className="progress-bar" style={{ width: `${uploadProgress}%` }} />
                                </div>
                              </div>
                            )}
                            {form.attachments.length > 0 && (
                              <div className="attachment-list mt-3">
                                <div className="text-muted fs-13 mb-2">Attached files</div>
                                {form.attachments.map((file) => (
                                  <div className="attachment-row" key={file.key}>
                                    <span className="attachment-icon">
                                      <IconifyIcon icon={file.contentType?.startsWith('image/') ? 'bx:image' : 'bx:paperclip'} />
                                    </span>
                                    <span className="attachment-meta">
                                      <span className="attachment-name" title={attachmentName(file)}>{attachmentName(file)}</span>
                                      <span className="attachment-detail">{attachmentExtension(file)}{file.size ? ` · ${formatFileSize(file.size)}` : ''}</span>
                                    </span>
                                    {file.url && (
                                      <a className="attachment-download" href={file.url} target="_blank" rel="noreferrer" aria-label={`Download ${attachmentName(file)}`}>
                                        <IconifyIcon icon="bx:download" />
                                      </a>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </Form.Group>
                        </>
                      )}
                      {isTodoPage && showTodoDetails && (
                        <Form.Group className="todo-composer-attachments">
                          <DropzoneFormInput
                            label="Attachments (optional)"
                            labelClassName="form-label"
                            iconProps={{ icon: 'bx:cloud-upload', height: 30, width: 30 }}
                            text="Attach files"
                            helpText={<span className="text-muted fs-13">PDF, DOC/DOCX, XLS/XLSX, PPT/PPTX, CSV, TXT, JPG/JPEG, PNG, WebP. Up to 5 files, 25 MB each.</span>}
                            showPreview={false}
                            onFileUpload={uploadFiles}
                          />
                          {uploading && (
                            <div className="text-muted fs-13 mt-2">
                              <Spinner className="spinner-border-sm me-2" tag="span" />
                              {uploadProgress === 100 ? 'Scanning and saving attachments...' : `Uploading attachments... ${uploadProgress}%`}
                            </div>
                          )}
                          {form.attachments.map((file) => (
                            <div className="d-flex align-items-center justify-content-between border rounded p-2 mt-2 fs-13" key={file.key}>
                              {file.url ? (
                                <a className="text-truncate me-2" href={file.url} target="_blank" rel="noreferrer">{attachmentName(file)}</a>
                              ) : (
                                <span className="text-truncate me-2">{attachmentName(file)}</span>
                              )}
                              <Button
                                type="button"
                                size="sm"
                                variant="link"
                                className="text-danger p-0"
                                aria-label={`Remove ${attachmentName(file)}`}
                                onClick={() => setForm((value) => ({ ...value, attachments: value.attachments.filter((item) => item.key !== file.key) }))}
                              >
                                <IconifyIcon icon="bx:x" />
                              </Button>
                            </div>
                          ))}
                        </Form.Group>
                      )}
                      <div className={isTodoPage ? 'todo-composer-actions d-flex gap-2' : 'col-12 d-flex gap-2'}>
                        {isTodoPage && (
                          <Button type="button" variant="link" className="text-decoration-none px-2" onClick={() => setShowTodoDetails((visible) => !visible)}>
                            <IconifyIcon icon="bx:slider-alt" className="me-1" />
                            {showTodoDetails ? 'Fewer details' : 'Details'}
                          </Button>
                        )}
                        <Button type="submit" className="text-nowrap" disabled={uploading}>
                          {uploading ? 'Uploading...' : editingId ? `Update ${itemName}` : isTodoPage ? 'Add task' : `Create ${itemName}`}
                        </Button>
                        {editingId && (
                          <Button type="button" variant="light" onClick={() => {
                            setEditingId('')
                            resetForm()
                          }}>
                            Cancel
                          </Button>
                        )}
                      </div>
                    </Form>
                  </div>
                </Col>
                </Row>
              </CardBody>
            </Card>
          )}
        </Col>
      </Row>

      <Card className={isTodoPage ? 'todo-list-card border-0' : undefined}>
        {(!isTodoPage || error) && (
        <CardBody className={isTodoPage ? 'pb-0' : undefined}>
          {!isTodoPage && <div className="d-flex align-items-center justify-content-between gap-3 flex-wrap mb-3">
            <div>
              <h4 className="card-title mb-1">{pageTitle}<InfoTooltip label={pageTitle} text={panelDescription} /></h4>
            </div>
            <Badge bg="light" text="dark">
              {visibleTodos.length} {itemName.toLowerCase()}s
            </Badge>
          </div>}
          {error && <Alert variant="danger">{error}</Alert>}
          {!isTodoPage && <div className="d-flex gap-2 flex-wrap">
            <div style={{ flex: '1 1 280px' }}>
              <div className="search-bar">
                <span>
                  <IconifyIcon icon="bx:search-alt" />
                </span>
                <input type="search" className="form-control" aria-label="Search tasks" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={`Search ${itemName.toLowerCase()} title`} />
              </div>
            </div>
            {!isTodoPage && (
              <div style={{ flex: '1 1 240px' }}>
                <Form.Select aria-label="Filter by assignee" value={assigneeFilter} onChange={(event) => setAssigneeFilter(event.target.value)}>
                  <option value="">All assignees</option>
                  {users.map((person) => (
                    <option key={person._id} value={person._id}>
                      {person.name}
                    </option>
                  ))}
                </Form.Select>
              </div>
            )}
            {!isTodoPage && (
              <div style={{ flex: '1 1 240px' }}>
                <Form.Select aria-label="Filter by creator" value={creatorFilter} onChange={(event) => setCreatorFilter(event.target.value)}>
                  <option value="">All creators</option>
                  {users.map((person) => (
                    <option key={person._id} value={person._id}>{person.name}</option>
                  ))}
                </Form.Select>
              </div>
            )}
            {!isTodoPage && (isAdminPanel || isDirectorPanel) && (
              <div style={{ flex: '1 1 240px' }}>
                <Form.Select aria-label="Filter by manager team" value={managerFilter} onChange={(event) => setManagerFilter(event.target.value)}>
                  <option value="">All manager teams</option>
                  {managers.map((manager) => <option key={manager._id} value={manager._id}>{manager.name}'s team</option>)}
                </Form.Select>
              </div>
            )}
            {!isTodoPage && (
              <div style={{ flex: '1 1 190px' }}>
                <Form.Select aria-label="Filter by group" value={groupFilter} onChange={(event) => setGroupFilter(event.target.value)}>
                  <option value="">All groups</option>
                  {groups.map((group) => (
                    <option key={group} value={group}>
                      {group}
                    </option>
                  ))}
                </Form.Select>
              </div>
            )}
            {!isTodoPage && (
              <div style={{ flex: '1 1 220px' }}>
                <Form.Select aria-label="Filter by project" value={projectFilter} onChange={(event) => setProjectFilter(event.target.value)}>
                  <option value="">All projects</option>
                  {projects.map((project) => (
                    <option key={project._id} value={project._id}>{project.name}</option>
                  ))}
                </Form.Select>
              </div>
            )}
            <div style={{ flex: '1 1 190px' }}>
              <Form.Select aria-label="Filter by status" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); if (isAllTasksPage) setTaskPage(1) }}>
                <option value="">All statuses</option>
                {(isTodoPage ? todoStatuses : taskStatuses).map((status) => (
                  <option key={status} value={status}>
                    {status === 'To Do' ? 'Pending' : isTodoPage ? status : taskStatusLabel(status)}
                  </option>
                ))}
              </Form.Select>
            </div>
            <div style={{ flex: '1 1 190px' }}>
              <Form.Select aria-label="Filter by priority" value={priorityFilter} onChange={(event) => setPriorityFilter(event.target.value)}>
                <option value="">All priorities</option>
                <option>Low</option>
                <option>Medium</option>
                <option>High</option>
                {!isTodoPage && <option>Critical</option>}
              </Form.Select>
            </div>
            <div style={{ flex: '0 1 170px' }}>
              <Form.Control type="date" value={fromDateFilter} onChange={(event) => setFromDateFilter(event.target.value)} aria-label="From deadline" />
            </div>
            <div style={{ flex: '0 1 170px' }}>
              <Form.Control type="date" value={toDateFilter} onChange={(event) => setToDateFilter(event.target.value)} aria-label="To deadline" />
            </div>
            {filtersActive && (
              <Button variant="light" type="button" onClick={clearFilters} className="todo-clear-filters">
                Clear filters
              </Button>
            )}
          </div>}
          {isAllTasksPage && <div className="text-muted small mt-2">Status applies to all tasks. Other filters apply to the current page.</div>}
        </CardBody>
        )}
        {isTodoPage ? (
          <div className="todo-simple-list">
            {loading && (
              <div className="todo-simple-loading">
                <Spinner className="spinner-border-sm me-2" tag="span" />
                <span className="text-muted">Loading todos...</span>
              </div>
            )}
            {!loading && visibleTodos.map((todo) => {
              const completed = todo.status === 'Completed' || todo.status === 'Done'
              return (
                <div className={`todo-simple-row ${completed ? 'is-completed' : ''}`} key={todo._id}>
                  <Form.Check
                    type="checkbox"
                    checked={completed}
                    aria-label={`Mark ${todo.title} complete`}
                    onChange={(event) => updateStatus(todo, event.target.checked ? 'Completed' : 'Pending')}
                  />
                  <button type="button" className="todo-simple-title" onClick={() => editTask(todo)}>
                    <span>{todo.title}</span>
                    {isOverdue(todo) && <small className="text-danger">Overdue</small>}
                  </button>
                  <div className="todo-simple-meta">
                    {todo.dueDate && (
                      <span className={isOverdue(todo) ? 'text-danger' : 'text-muted'}>
                        <IconifyIcon icon="bx:calendar" className="me-1" />
                        {new Date(todo.dueDate).toLocaleDateString()}
                      </span>
                    )}
                    <Badge bg={priorityColor(todo.priority)} pill>{todo.priority}</Badge>
                  </div>
                  <div className="todo-simple-actions">
                    <Button variant="link" size="sm" onClick={() => editTask(todo)} aria-label={`Edit ${todo.title}`}>
                      <IconifyIcon icon="bx:edit" />
                    </Button>
                    <Button variant="link" size="sm" onClick={() => setDeleteTarget(todo)} aria-label={`Delete ${todo.title}`}>
                      <IconifyIcon icon="bx:trash" />
                    </Button>
                  </div>
                </div>
              )
            })}
            {!loading && !visibleTodos.length && (
              <div className="todo-simple-empty">
                <IconifyIcon icon="bx:calendar" />
                <h4>Focus on your day</h4>
                <p>Get things done with My Day, one task at a time.</p>
                <Button type="button" size="sm" onClick={focusTodoComposer}>Add a task</Button>
              </div>
            )}
          </div>
        ) : isApprovalRequiredPage ? (
        <div className="table-responsive table-centered">
          <Table hover className="mb-0 align-middle" style={{ minWidth: 860 }}>
            <thead className="bg-light bg-opacity-50">
              <tr>
                <th className="border-0 py-2" style={{ width: 120 }}>Task ID</th>
                <th className="border-0 py-2">Task summary</th>
                <th className="border-0 py-2">Task Owner</th>
                <th className="border-0 py-2">Current Assignee</th>
                <th className="border-0 py-2">Status</th>
                <th className="border-0 py-2" style={{ width: 220 }}>Submitted</th>
                <th className="border-0 py-2 text-center" style={{ width: 290 }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && <tr><td colSpan={7} className="text-center py-5"><Spinner className="spinner-border-sm me-2" tag="span" />Loading approval tasks...</td></tr>}
              {!loading && visibleTodos.map((todo) => (
                <tr key={todo._id}>
                  <td><Badge bg="light" text="dark">{todo.ticketNumber || '-'}</Badge></td>
                  <td style={{ whiteSpace: 'normal' }}>
                    <div className="fw-medium">{todo.title}</div>
                    {todo.description && <div className="text-muted fs-13">{todo.description}</div>}
                  </td>
                  <td>{personCell(taskOwner(todo))}</td>
                  <td>{personCell(personObject(todo.assignee))}</td>
                  <td><Badge bg="warning" text="dark">{taskStatusLabel(todo.status)}</Badge></td>
                  <td>
                    <div>{personObject(todo.submittedForReviewBy)?.name || 'Assignee'}</div>
                    <div className="text-muted fs-13">{todo.submittedForReviewAt ? new Date(todo.submittedForReviewAt).toLocaleString() : '-'}</div>
                  </td>
                  <td>
                    <div className="d-flex justify-content-center gap-2 flex-wrap">
                      <Button size="sm" variant="success" onClick={() => approveTask(todo)} disabled={reviewSavingId === todo._id || personId(todo.assignee) === user?._id || personId(todo.submittedForReviewBy) === user?._id}>{reviewSavingId === todo._id ? 'Saving...' : 'Approve'}</Button>
                      <Button size="sm" variant="outline-danger" onClick={() => { setDeclineTarget(todo); setDeclineComment('') }} disabled={reviewSavingId === todo._id || personId(todo.assignee) === user?._id}>Decline</Button>
                      <Link to={`/tasks/${todo._id}`} className="btn btn-sm btn-outline-primary">View task</Link>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
        ) : (
        <div className="table-responsive table-centered">
          <Table hover className="mb-0 align-middle" style={{ minWidth: isTodoPage ? 760 : 1280 }}>
            <thead className="bg-light bg-opacity-50">
              <tr>
                {isTodoPage && <th className="border-0 py-2 text-center" style={{ width: 48 }}>Done</th>}
                {!isTodoPage && <th className="border-0 py-2" style={{ width: 120 }}>Task ID</th>}
                <th className="border-0 py-2" style={{ minWidth: 360 }}>{itemName}</th>
                {!isTodoPage && <th className="border-0 py-2" style={{ width: 180 }}>Task Owner</th>}
                {!isTodoPage && <th className="border-0 py-2" style={{ width: 180 }}>Current Assignee</th>}
                {!isTodoPage && <th className="border-0 py-2" style={{ width: 180 }}>Created on</th>}
                <th className="border-0 py-2" style={{ width: 160 }}>Deadline</th>
                <th className="border-0 py-2" style={{ width: 130 }}>Status</th>
                <th className="border-0 py-2" style={{ width: 130 }}>Priority</th>
                {!isTodoPage && <th className="border-0 py-2 text-center" style={{ width: 80 }}>View</th>}
                {(isTodoPage || (!isAssignedToMePage && !isAdminPanel)) && <th className="border-0 py-2 text-center" style={{ width: isTodoPage ? 110 : 80 }}>{isTodoPage ? 'Actions' : 'Update'}</th>}
                {!isTodoPage && !isAssignedToMePage && !isAdminPanel && <th className="border-0 py-2 text-center" style={{ width: 80 }}>Delete</th>}
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={isTodoPage ? 6 : isAdminPanel || isAssignedToMePage ? 9 : 11} className="text-center py-5">
                    <Spinner className="spinner-border-sm me-2" tag="span" />
                    <span className="text-muted">Loading {itemName.toLowerCase()}s...</span>
                  </td>
                </tr>
              )}
              {!loading &&
                visibleTodos.map((todo) => {
                  const currentAssignee = personObject(todo.assignee)
                  const currentAssigneeId = personId(todo.assignee)

                  return (
                  <tr key={todo._id}>
                    {isTodoPage && <td className="text-center">
                      <Form.Check
                        type="checkbox"
                        checked={todo.status === 'Completed' || todo.status === 'Done'}
                        aria-label={`Mark ${todo.title} complete`}
                        onChange={(event) => updateStatus(todo, event.target.checked ? 'Completed' : 'Pending')}
                      />
                    </td>}
                    {!isTodoPage && (
                      <td>
                        <Badge bg="light" text="dark">{todo.ticketNumber || '-'}</Badge>
                      </td>
                    )}
                    <td style={{ whiteSpace: 'normal' }}>
                      <div className="fw-medium">{todo.title}</div>
                      {!isTodoPage && todo.description && <div className="text-muted fs-13">{todo.description}</div>}
                      {!isTodoPage && !!todo.labels?.length && (
                        <div className="d-flex gap-1 flex-wrap mt-1">
                          {todo.labels.map((label) => (
                            <Badge bg="light" text="dark" key={label}>{label}</Badge>
                          ))}
                        </div>
                      )}
                    </td>
                    {!isTodoPage && <td>{personCell(taskOwner(todo))}</td>}
                    {!isTodoPage && <td>
                      {canAssign && canReassignTask(todo) ? (
                        <Form.Select size="sm" value={personId(todo.assignee) || ''} onChange={(event) => reassignTask(todo, event.target.value)}>
                          {currentAssignee && !taskAssignees.some((person) => person._id === currentAssigneeId) && (
                            <option value={currentAssigneeId} disabled>{currentAssignee.name} ({currentAssignee.role})</option>
                          )}
                          {taskAssignees.map((person) => (
                            <option key={person._id} value={person._id}>
                              {person.name}
                            </option>
                          ))}
                        </Form.Select>
                      ) : (
                        personCell(currentAssignee)
                      )}
                    </td>}
                    {!isTodoPage && <td>{todo.createdAt ? new Date(todo.createdAt).toLocaleString() : '-'}</td>}
                    <td>
                      {isAdminPanel ? (
                        todo.dueDate ? new Date(todo.dueDate).toLocaleDateString() : '—'
                      ) : !isTodoPage ? (
                        <Form.Control
                          size="sm"
                          type="date"
                          value={todo.dueDate?.slice(0, 10) || ''}
                          disabled
                          aria-label={`Change deadline for ${todo.title}`}
                          title="Deadline is locked after task creation"
                        />
                      ) : (
                        todo.dueDate ? new Date(todo.dueDate).toLocaleDateString() : '-'
                      )}
                      {isOverdue(todo) && <Badge bg="danger" className="ms-2">Exceeded Deadline</Badge>}
                    </td>
                    <td>
                      {!isTodoPage ? (
                        todo.status === 'Review' || todo.status === 'Done' || (!canEditTask(todo) && personId(todo.assignee) !== user?._id) ? <Badge bg={statusVariant(todo.status)} text={statusVariant(todo.status) === 'warning' ? 'dark' : undefined}>{taskStatusLabel(todo.status)}</Badge> : (
                          <Form.Select size="sm" value={todo.status} onChange={(event) => updateStatus(todo, event.target.value as TaskStatus)}>
                            {editableTaskStatuses.filter((status) => status !== 'Review').map((status) => <option key={status} value={status}>{taskStatusLabel(status)}</option>)}
                          </Form.Select>
                        )
                      ) : (
                        <Badge bg={statusVariant(todo.status)}>{todo.status}</Badge>
                      )}
                      {todo.completedAt && <span className="text-muted fs-13 ms-2">{new Date(todo.completedAt).toLocaleDateString()}</span>}
                    </td>
                    <td className={`text-${priorityColor(todo.priority)}`}>
                      {isAdminPanel ? (
                        <Badge bg={priorityColor(todo.priority)} text={priorityColor(todo.priority) === 'warning' ? 'dark' : undefined}>{todo.priority}</Badge>
                      ) : !isTodoPage ? (
                        <Form.Select size="sm" disabled value={todo.priority} title="Priority is locked after task creation">
                          <option>Low</option>
                          <option>Medium</option>
                          <option>High</option>
                          <option>Critical</option>
                        </Form.Select>
                      ) : (
                        <>
                          <IconifyIcon icon="bxs:circle" className="me-1" />
                          {todo.priority}
                        </>
                      )}
                    </td>
                    {!isTodoPage && <td className="text-center">
                      {!isTodoPage ? (
                        <Link to={`/tasks/${todo._id}`} className="btn btn-soft-primary btn-sm text-nowrap">
                          View
                        </Link>
                      ) : (
                        '-'
                      )}
                    </td>}
                    {(isTodoPage || (!isAssignedToMePage && !isAdminPanel)) && <td className="text-center">
                      {isTodoPage ? (
                        <div className="d-inline-flex gap-1">
                          <Button variant="soft-secondary" size="sm" onClick={() => editTask(todo)} aria-label={`Edit ${todo.title}`}>
                            <IconifyIcon icon="bx:edit" className="fs-16" />
                          </Button>
                          <Button variant="soft-danger" size="sm" type="button" onClick={() => setDeleteTarget(todo)} aria-label={`Delete ${todo.title}`}>
                            <IconifyIcon icon="bx:trash" className="fs-16" />
                          </Button>
                        </div>
                      ) : canEditTask(todo) ? (
                        <Link to={`/tasks/${todo._id}/edit`} className="btn btn-soft-secondary btn-sm">
                          <IconifyIcon icon="bx:edit" className="fs-16" />
                        </Link>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>}
                    {!isTodoPage && !isAssignedToMePage && !isAdminPanel && <td className="text-center">
                      {!isAdminPanel && isCreatedByMePage ? (
                        <Button variant="soft-danger" size="sm" type="button" onClick={() => confirmTaskDeletion(todo)} aria-label={`Delete ${todo.title}`}>
                          <IconifyIcon icon="bx:trash" className="fs-16" />
                        </Button>
                      ) : '-'}
                    </td>}
                  </tr>
                  )
                })}
            </tbody>
          </Table>
        </div>
        )}
        {!isTodoPage && !loading && !visibleTodos.length && (
          <div className="p-3">
            <Alert variant="info" className="mb-0">
              No {itemName.toLowerCase()}s found
            </Alert>
          </div>
        )}
        {isAllTasksPage && !loading && taskTotal > 0 && (
          <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 p-3">
            <span>Page {taskPage} of {Math.ceil(taskTotal / TASK_PAGE_SIZE)} · {taskTotal} tasks</span>
            <div className="d-flex gap-2">
              <Button variant="outline-secondary" size="sm" disabled={taskPage === 1} onClick={() => setTaskPage((page) => page - 1)}>Previous</Button>
              <Button variant="outline-secondary" size="sm" disabled={taskPage * TASK_PAGE_SIZE >= taskTotal} onClick={() => setTaskPage((page) => page + 1)}>Next</Button>
            </div>
          </div>
        )}
      </Card>
      <DeleteConfirmModal
        show={!!deleteTarget}
        title={isTodoPage ? 'Delete todo?' : 'Archive task?'}
        itemName={deleteTarget?.title}
        message={isTodoPage ? undefined : 'This task will be archived and retained with its history.'}
        confirmLabel={isTodoPage ? undefined : 'Archive task'}
        confirming={deleting}
        onCancel={() => setDeleteTarget(undefined)}
        onConfirm={deleteTask}
      />
      <Modal show={Boolean(declineTarget)} onHide={() => !reviewSavingId && setDeclineTarget(undefined)} centered>
        <Form onSubmit={declineTask}>
          <Modal.Header closeButton={!reviewSavingId}><Modal.Title>Decline task</Modal.Title></Modal.Header>
          <Modal.Body>
            <p className="text-muted">Explain what must be completed before “{declineTarget?.title}” can be submitted again.</p>
            <Form.Group>
              <Form.Label>Decline note</Form.Label>
              <Form.Control required as="textarea" rows={4} value={declineComment} onChange={(event) => setDeclineComment(event.target.value)} placeholder="List the missing criteria or corrections required" />
              <Form.Text className="text-muted">Attachments are not available for approval decisions.</Form.Text>
            </Form.Group>
          </Modal.Body>
          <Modal.Footer><Button variant="light" type="button" onClick={() => setDeclineTarget(undefined)} disabled={Boolean(reviewSavingId)}>Cancel</Button><Button variant="danger" type="submit" disabled={!declineComment.trim() || Boolean(reviewSavingId)}>{reviewSavingId ? 'Declining...' : 'Decline task'}</Button></Modal.Footer>
        </Form>
      </Modal>
      </div>
    </>
  )
}

export default TODO
