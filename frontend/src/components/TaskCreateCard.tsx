import { FormEvent, useEffect, useRef, useState } from 'react'
import { Alert, Button, Card, CardBody, Col, Form, Row } from 'react-bootstrap'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import ReactSelect from 'react-select'
import { toast } from 'react-toastify'

import DropzoneFormInput from '@/components/form/DropzoneFormInput'
import InfoTooltip from '@/components/InfoTooltip'
import IconifyIcon from '@/components/wrappers/IconifyIcon'
import Spinner from '@/components/Spinner'
import { apiFetch } from '@/helpers/api'
import { uploadMultipartFiles } from '@/helpers/upload'
import { useAuthStore } from '@/store/authStore'
import type { UploadFileType } from '@/types/component-props'
import type { UserType } from '@/types/auth'
import { formatFileSize } from '@/utils/other'

type TaskAttachment = { key: string; url?: string; contentType?: string; originalName?: string; size?: number; checksum?: string; attachmentToken?: string }
type AssigneeOption = { value: string; label: string }
type ProjectPerson = Pick<UserType, '_id' | 'name' | 'email' | 'role' | 'status'>
type TaskProject = { _id: string; name: string; code?: string; department?: { _id: string; name: string }; departments?: { _id: string; name: string }[]; owner?: ProjectPerson; members?: ProjectPerson[]; viewers?: ProjectPerson[] }
type TaskMilestone = { _id: string; name: string; project?: string | Pick<TaskProject, '_id'>; dueDate?: string }
type Task = {
  _id: string
  title?: string
  description?: string
  acceptanceCriteria?: string
  assignee?: string | Pick<UserType, '_id' | 'name' | 'email' | 'role' | 'status'>
  accountableOwner?: string | Pick<UserType, '_id'>
  createdBy?: string | Pick<UserType, '_id'>
  collaborators?: Array<string | Pick<UserType, '_id'>>
  accessUsers?: Array<string | Pick<UserType, '_id'>>
  project?: string | Pick<TaskProject, '_id' | 'name'>
  milestone?: string | Pick<TaskMilestone, '_id'>
  priority?: string
  status?: string
  dueDate?: string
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
  assignee: '',
  collaborators: [] as string[],
  accessUsers: [] as string[],
  project: '',
  milestone: '',
  priority: 'Medium',
  status: 'To Do',
  dueDate: '',
  projectEpic: '',
  attachments: [] as TaskAttachment[],
}

function attachmentName(file: TaskAttachment) {
  return (file.originalName || file.key).replace(/^\.?\//, '')
}

function attachmentExtension(file: TaskAttachment) {
  return attachmentName(file).split('.').pop()?.toUpperCase() || 'FILE'
}

function localDateTimeValue(value?: string) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (number: number) => String(number).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

const TaskCreateCard = ({ taskId }: { taskId?: string }) => {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const initialProject = searchParams.get('project') || ''
  const token = useAuthStore((state) => state.token)
  const isAuthenticated = Boolean(token)
  const user = useAuthStore((state) => state.user)
  const [users, setUsers] = useState<UserType[]>([])
  const [participants, setParticipants] = useState<UserType[]>([])
  const [projects, setProjects] = useState<TaskProject[]>([])
  const [currentProjectName, setCurrentProjectName] = useState('')
  const [milestones, setMilestones] = useState<TaskMilestone[]>([])
  const [taskOwnerIds, setTaskOwnerIds] = useState<string[]>([])
  const [taskCreatorId, setTaskCreatorId] = useState('')
  const [form, setForm] = useState(emptyForm)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [pendingUploads, setPendingUploads] = useState(0)
  const pendingUploadsRef = useRef(0)
  const createRequestRef = useRef<{ body: string; key: string } | undefined>(undefined)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [uploadFailed, setUploadFailed] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const canAssignGeneral = ['director', 'manager', 'team-lead'].includes(user?.role || '')
  const canAssign = Boolean(user) && !['admin', 'superadmin'].includes(user?.role || '')
  const assigneeLabel = user?.role === 'director' ? 'manager' : user?.role === 'manager' ? 'team lead' : user?.role === 'team-lead' ? 'team member' : 'assignee'
  const uploading = pendingUploads > 0
  const canEditExistingTask = !taskId || ['admin', 'superadmin'].includes(user?.role || '') || taskOwnerIds.includes(user?._id || '')
  const canReassign = canAssignGeneral || Boolean(taskId && form.project && taskCreatorId === user?._id)

  const updatePendingUploads = (change: number) => {
    pendingUploadsRef.current = Math.max(0, pendingUploadsRef.current + change)
    setPendingUploads(pendingUploadsRef.current)
  }

  useEffect(() => {
    const token = useAuthStore.getState().token
    if (!token) return
    setLoading(true)
    Promise.all([
      canAssignGeneral ? apiFetch<{ data: UserType[] }>('/tasks/assignees', { token }) : Promise.resolve({ data: [] }),
      canAssignGeneral ? apiFetch<{ data: UserType[] }>('/tasks/participants', { token }) : Promise.resolve({ data: [] }),
      canAssign ? apiFetch<{ data: TaskProject[] }>('/projects', { token }) : Promise.resolve({ data: [] }),
      canAssign ? apiFetch<{ data: TaskMilestone[] }>('/projects/milestones', { token }) : Promise.resolve({ data: [] }),
      taskId ? apiFetch<{ data: Task }>(`/tasks/${taskId}`, { token }) : Promise.resolve(undefined),
    ])
      .then(([userRes, participantRes, projectRes, milestoneRes, taskRes]) => {
        const availableUsers = [...userRes.data]
        const currentAssignee = taskRes?.data?.assignee
        if (currentAssignee && typeof currentAssignee === 'object' && !availableUsers.some((person) => person._id === currentAssignee._id)) {
          availableUsers.push(currentAssignee)
        }
        setUsers(availableUsers)
        setParticipants(participantRes.data)
        const availableProjects = projectRes.data.filter((project) => project.owner?._id === user?._id || project.members?.some((member) => member._id === user?._id))
        setProjects(availableProjects)
        setMilestones(milestoneRes.data)
        if (!taskId && initialProject && availableProjects.some((project) => project._id === initialProject)) setForm((current) => ({ ...current, project: initialProject }))
        if (taskRes?.data) {
          const task = taskRes.data
          setCurrentProjectName(typeof task.project === 'object' ? task.project.name : '')
          setTaskOwnerIds([task.createdBy, task.accountableOwner].map((person) => typeof person === 'object' ? person._id : person).filter(Boolean) as string[])
          setTaskCreatorId(typeof task.createdBy === 'object' ? task.createdBy._id : task.createdBy || '')
          setForm({
            title: task.title || '',
            description: task.description || '',
            assignee: typeof task.assignee === 'object' ? task.assignee._id : task.assignee || '',
            collaborators: (task.collaborators || []).map((collaborator) => typeof collaborator === 'object' ? collaborator._id : collaborator),
            accessUsers: (task.accessUsers || []).map((person) => typeof person === 'object' ? person._id : person),
            project: typeof task.project === 'object' ? task.project._id : task.project || '',
            milestone: typeof task.milestone === 'object' ? task.milestone._id : task.milestone || '',
            priority: task.priority || 'Medium',
            status: task.status || 'To Do',
            dueDate: localDateTimeValue(task.dueDate),
            projectEpic: task.projectEpic || '',
            attachments: task.attachments || [],
          })
        }
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Unable to load users'))
      .finally(() => setLoading(false))
  }, [canAssign, canAssignGeneral, initialProject, isAuthenticated, taskId, user?._id, user?.role])

  const uploadFiles = async (files: UploadFileType[]) => {
    if (!token || !files.length) return
    updatePendingUploads(1)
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
      updatePendingUploads(-1)
    }
  }

  const removeAttachment = (key: string) => {
    setForm((value) => ({ ...value, attachments: value.attachments.filter((file) => file.key !== key) }))
  }

  const saveTask = async (event: FormEvent) => {
    event.preventDefault()
    if (!token) return
    if (pendingUploadsRef.current > 0) {
      toast.error('Please wait until attachments finish uploading before saving the task.')
      return
    }
    if (uploadFailed) {
      toast.error('Attachment upload failed. Please upload the file again before saving the task.')
      return
    }
    if ((!taskId || canReassign) && !form.assignee) {
      toast.error('Please select an assignee')
      return
    }
    if (!taskId && !canAssignGeneral && !form.project) {
      toast.error('Select a project where you are the owner or a collaborator.')
      return
    }
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const taskFields = {
        title: form.title,
        description: form.description,
        projectEpic: form.projectEpic,
        ...(!taskId ? { project: form.project } : {}),
        ...(!taskId || canAssignGeneral ? { milestone: form.milestone, collaborators: form.collaborators, accessUsers: form.accessUsers } : {}),
        attachments: form.attachments,
        ...(!taskId ? { priority: form.priority, dueDate: form.dueDate ? new Date(form.dueDate).toISOString() : '' } : {}),
      }
      const body = JSON.stringify(!taskId || canReassign ? { ...taskFields, assignee: form.assignee } : taskFields)
      if (!taskId && createRequestRef.current?.body !== body) {
        const bytes = crypto.getRandomValues(new Uint8Array(16))
        createRequestRef.current = { body, key: Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('') }
      }
      const response = await apiFetch<{ data: Task }>(taskId ? `/tasks/${taskId}` : '/tasks', {
        method: taskId ? 'PATCH' : 'POST',
        token,
        ...(!taskId && createRequestRef.current ? { headers: { 'Idempotency-Key': createRequestRef.current.key } } : {}),
        body,
      })
      toast.success(taskId ? 'Task updated successfully' : 'Task assigned successfully')
      if (taskId) {
        navigate(`/tasks/${taskId}`)
      } else {
        window.dispatchEvent(new Event('todos:changed'))
        navigate(`/tasks/${response.data._id}`)
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : taskId ? 'Unable to update task' : 'Unable to create task'
      toast.error(message)
    } finally {
      setSaving(false)
    }
  }

  const selectedProject = projects.find((project) => project._id === form.project)
  const projectMembers = selectedProject ? [selectedProject.owner, ...(selectedProject.members || [])].filter((person): person is ProjectPerson => Boolean(person && person.status === 'active' && !['admin', 'superadmin'].includes(person.role))) : []
  const projectViewers = (selectedProject?.viewers || []).filter((person) => person.status === 'active' && !['admin', 'superadmin'].includes(person.role))
  const creatorId = taskId ? taskCreatorId : user?._id
  const assigneeOptions: AssigneeOption[] = (selectedProject ? projectMembers.filter((person) => person._id !== creatorId) : users).map((user) => ({
    value: user._id,
    label: `${user.name} (${user.email}) - ${user.role}`,
  }))
  const participantOptions: AssigneeOption[] = (selectedProject ? projectMembers : participants).map((person) => ({
    value: person._id,
    label: `${person.name} (${person.email}) - ${person.role}`,
  }))
  const viewerOptions: AssigneeOption[] = (selectedProject ? [...projectMembers, ...projectViewers] : participants).map((person) => ({ value: person._id, label: `${person.name} (${person.email}) - ${person.role}` }))

  return (
    <Card className="border-0 shadow-sm">
      <CardBody className="p-3 p-lg-4">
        <div className="d-flex align-items-start justify-content-between gap-3 border-bottom pb-3 mb-4">
          <div>
            <h4 className="card-title mb-1">{taskId ? 'Update Task' : 'Skydecor Task Assignment'}</h4>
            <div className="text-muted">{taskId ? 'Update the selected task without leaving the task detail workflow.' : `Assign practical work to a ${assigneeLabel} for Skydecor’s sales, design, production, or customer operations.`}</div>
          </div>
          <span className="avatar-md rounded-circle bg-primary bg-opacity-10 text-primary d-inline-flex align-items-center justify-content-center flex-shrink-0">
            <IconifyIcon icon="bx:task" className="fs-20" />
          </span>
        </div>
        {error && <Alert variant="danger">{error}</Alert>}
        {message && <Alert variant="success">{message}</Alert>}
        {loading ? (
          <div className="py-3">
            <Spinner className="spinner-border-sm me-2" tag="span" />
            <span className="text-muted">Loading team members...</span>
          </div>
        ) : taskId && !canEditExistingTask ? (
          <Alert variant="info" className="mb-0">
            Only the task owner can update this task. You can still add notes or submit work for approval from the <Link to={`/tasks/${taskId}`}>task detail</Link> page.
          </Alert>
        ) : (
          <Form onSubmit={saveTask}>
            <Row className="g-3 align-items-start">
            <Form.Group as={Col} lg={6}>
              <Form.Label className="fs-14 mb-1">Task title</Form.Label>
              <Form.Control
                required
                value={form.title}
                onChange={(event) => setForm({ ...form, title: event.target.value })}
                placeholder="e.g. Share Design Master catalogue with dealer"
              />
            </Form.Group>
            {canAssign && (!taskId || canReassign) && (
              <Form.Group as={Col} lg={6}>
                <Form.Label className="fs-14 mb-1">Assign to</Form.Label>
                <ReactSelect<AssigneeOption>
                  classNamePrefix="react-select"
                  options={assigneeOptions}
                  value={assigneeOptions.find((option) => option.value === form.assignee) ?? null}
                  onChange={(option) => setForm({ ...form, assignee: option?.value ?? '' })}
                  placeholder={!canAssignGeneral && !selectedProject ? 'Select a project first' : 'Search by name, email, or role'}
                  isDisabled={Boolean(taskId && form.status === 'Review') || (!canAssignGeneral && !selectedProject)}
                  isClearable
                  isSearchable
                />
                {taskId && form.status === 'Review' && <Form.Text>Approve or decline the submission before reassigning this task.</Form.Text>}
              </Form.Group>
            )}
            {canAssign && (!taskId || canAssignGeneral) && (
              <Form.Group as={Col} xs={12}>
                <Form.Label className="fs-14 mb-1">Collaborators</Form.Label>
                <ReactSelect<AssigneeOption, true>
                  isMulti
                  classNamePrefix="react-select"
                  options={participantOptions.filter((option) => option.value !== form.assignee && !form.accessUsers.includes(option.value))}
                  value={participantOptions.filter((option) => form.collaborators.includes(option.value))}
                  onChange={(options) => setForm({ ...form, collaborators: options.map((option) => option.value) })}
                  placeholder="Optional team members who can contribute"
                />
              </Form.Group>
            )}
            {canAssign && (!taskId || canAssignGeneral) && (
              <Form.Group as={Col} xs={12}>
                <Form.Label className="fs-14 mb-1">Additional viewers</Form.Label>
                <ReactSelect<AssigneeOption, true>
                  isMulti
                  classNamePrefix="react-select"
                  options={viewerOptions.filter((option) => option.value !== form.assignee && !form.collaborators.includes(option.value))}
                  value={viewerOptions.filter((option) => form.accessUsers.includes(option.value))}
                  onChange={(options) => setForm({ ...form, accessUsers: options.map((option) => option.value) })}
                  placeholder="Optional read-only team access"
                />
              </Form.Group>
            )}

            <Form.Group as={Col} lg={4} md={6}>
              <Form.Label className="fs-14 mb-1">Project{taskId && <InfoTooltip label="task project" text="The project cannot be changed after creation because it determines who approves the task." />}</Form.Label>
              <Form.Select value={form.project} required={!canAssignGeneral} disabled={Boolean(taskId)} onChange={(event) => setForm({ ...form, project: event.target.value, milestone: '', assignee: '', collaborators: [], accessUsers: [] })}>
                <option value="">{canAssignGeneral ? 'No project' : 'Select a project'}</option>
                {taskId && form.project && !projects.some((project) => project._id === form.project) && <option value={form.project}>{currentProjectName || 'Current project'}</option>}
                {projects.map((project) => <option value={project._id} key={project._id}>{project.name}{project.departments?.length ? ` · ${project.departments.map((department) => department.name).join(', ')}` : project.department?.name ? ` · ${project.department.name}` : ''}</option>)}
              </Form.Select>
            </Form.Group>
            <Form.Group as={Col} lg={4} md={6}>
              <Form.Label className="fs-14 mb-1">Milestone</Form.Label>
              <Form.Select value={form.milestone} disabled={!form.project || Boolean(taskId && !canAssignGeneral)} onChange={(event) => {
                const milestone = milestones.find((item) => item._id === event.target.value)
                setForm((current) => ({ ...current, milestone: event.target.value, ...(!taskId && milestone ? { title: milestone.name, dueDate: milestone.dueDate ? `${milestone.dueDate.slice(0, 10)}T` : '' } : {}) }))
              }}>
                <option value="">No milestone</option>
                {milestones.filter((milestone) => (typeof milestone.project === 'object' ? milestone.project._id : milestone.project) === form.project).map((milestone) => <option value={milestone._id} key={milestone._id}>{milestone.name}</option>)}
              </Form.Select>
            </Form.Group>
            <Form.Group as={Col} lg={4} md={6}>
              <Form.Label className="fs-14 mb-1">Priority</Form.Label>
              <Form.Select disabled={Boolean(taskId)} value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}>
                <option>Critical</option>
                <option>High</option>
                <option>Medium</option>
                <option>Low</option>
              </Form.Select>
            </Form.Group>
            <Form.Group as={Col} lg={4} md={6}>
              <Form.Label className="fs-14 mb-1">Deadline</Form.Label>
              <div className="d-flex gap-2">
                <Form.Control required disabled={Boolean(taskId)} aria-label="Deadline date" type="date" value={form.dueDate.slice(0, 10)} onChange={(event) => setForm({ ...form, dueDate: `${event.target.value}T${form.dueDate.slice(11, 16)}` })} />
                <Form.Control required disabled={Boolean(taskId)} aria-label="Deadline time" type="time" value={form.dueDate.slice(11, 16)} onChange={(event) => setForm({ ...form, dueDate: `${form.dueDate.slice(0, 10)}T${event.target.value}` })} />
              </div>
              {taskId && <Form.Text className="text-muted">Deadline and priority are locked after task creation.</Form.Text>}
            </Form.Group>
            <Form.Group as={Col} xs={12}>
              <Form.Label className="fs-14 mb-1">Task brief and expected outcome</Form.Label>
              <Form.Control
                as="textarea"
                rows={3}
                required
                value={form.description}
                onChange={(event) => setForm({ ...form, description: event.target.value })}
                placeholder="What needs to be completed? Mention customer, dealer, product range, sample, catalogue, or dispatch detail when relevant."
              />
            </Form.Group>

            <Col xs={12}>
              <DropzoneFormInput
                label="Attachments (optional)"
                labelClassName="fs-14 mb-1"
                iconProps={{ icon: 'bx:cloud-upload', height: 34, width: 34 }}
                text="Drag & drop files here, or browse"
                helpText={<span className="text-muted fs-13">PDF, DOC/DOCX, XLS/XLSX, PPT/PPTX, CSV, TXT, JPG/JPEG, PNG, WebP. Up to 5 files, 25 MB each.</span>}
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
                      <Button variant="link" className="attachment-remove" onClick={() => removeAttachment(file.key)} aria-label={`Remove ${attachmentName(file)}`}>
                        <IconifyIcon icon="bx:x" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </Col>
            <Col xs={12} className="d-flex justify-content-end gap-2 border-top pt-3 mt-1">
              <Button type="submit" disabled={saving || uploading}>
                {uploading ? 'Uploading...' : saving ? 'Saving...' : taskId ? 'Update Task' : 'Create Task'}
              </Button>
              <Link to="/tasks/all" className="btn btn-light">
                Cancel
              </Link>
            </Col>
            </Row>
          </Form>
        )}
      </CardBody>
    </Card>
  )
}

export default TaskCreateCard
