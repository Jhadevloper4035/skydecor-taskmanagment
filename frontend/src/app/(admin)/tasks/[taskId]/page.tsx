import { FormEvent, useEffect, useState } from 'react'
import { Alert, Badge, Button, Card, CardBody, Col, Form, Modal, Row } from 'react-bootstrap'
import { Link, useParams } from 'react-router-dom'
import { toast } from 'react-toastify'

import DropzoneFormInput from '@/components/form/DropzoneFormInput'
import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import PageMetaData from '@/components/PageTitle'
import Spinner from '@/components/Spinner'
import IconifyIcon from '@/components/wrappers/IconifyIcon'
import { apiFetch } from '@/helpers/api'
import { uploadMultipartFiles } from '@/helpers/upload'
import { useAuthStore } from '@/store/authStore'
import { taskStatusLabel } from '@/utils/taskStatus'
import type { UploadFileType } from '@/types/component-props'
import type { UserType } from '@/types/auth'
import { formatFileSize } from '@/utils/other'

type TaskUser = Pick<UserType, '_id' | 'name' | 'email' | 'role' | 'status'>
type TaskAttachment = { key: string; url?: string; originalName?: string; contentType?: string; size?: number; checksum?: string; attachmentToken?: string }
type TaskNote = { _id: string; title: string; description: string; attachments?: TaskAttachment[]; createdBy?: string | TaskUser; createdAt?: string }
type TaskActivity = { _id: string; type: string; actor?: string | TaskUser; details?: string; createdAt?: string }
type TaskAssignment = { _id: string; action: string; actor?: string | TaskUser; assignee?: string | TaskUser; previousAssignee?: string | TaskUser; createdAt?: string }
type TaskReviewRejection = { comment: string; rejectedBy?: string | TaskUser; rejectedAt?: string }
type TaskReviewSubmission = { _id: string; description: string; attachments?: TaskAttachment[]; submittedBy?: string | TaskUser; submittedAt?: string; decision?: 'pending' | 'approved' | 'declined'; decisionComment?: string; decidedBy?: string | TaskUser; decidedAt?: string }
type WorkReference = { _id: string; name?: string; code?: string; dueDate?: string; owner?: string | TaskUser }

type Task = {
  _id: string
  ticketNumber?: string
  title: string
  description?: string
  acceptanceCriteria?: string
  assignee?: string | TaskUser
  accountableOwner?: string | TaskUser
  collaborators?: Array<string | TaskUser>
  accessUsers?: Array<string | TaskUser>
  department?: string | WorkReference
  project?: string | WorkReference
  milestone?: string | WorkReference
  parentTask?: { _id: string; ticketNumber?: string; title?: string; status?: string }
  createdBy?: string | TaskUser
  priority: string
  status: string
  dueDate?: string
  projectEpic?: string
  labels?: string[]
  dependenciesBlockers?: string
  technicalNotes?: string
  attachments?: TaskAttachment[]
  estimate?: string
  definitionOfDone?: string
  completedAt?: string
  completedBy?: string | TaskUser
  submittedForReviewAt?: string
  submittedForReviewBy?: string | TaskUser
  approvedAt?: string
  approvedBy?: string | TaskUser
  createdAt?: string
  updatedAt?: string
  notes?: TaskNote[]
  activity?: TaskActivity[]
  assignments?: TaskAssignment[]
  reviewRejections?: TaskReviewRejection[]
  reviewSubmissions?: TaskReviewSubmission[]
}

const personName = (person?: string | TaskUser | null) => (person && typeof person === 'object' ? person.name || 'Not assigned' : 'Not assigned')
const personRole = (person?: string | TaskUser | null) => (person && typeof person === 'object' ? person.role || '' : '')
const personId = (person?: string | TaskUser | null) => (person && typeof person === 'object' ? person._id : person || '')
const roleName = (role: string) => role.split('-').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' ')
const personLabel = (person?: string | TaskUser) => {
  const role = personRole(person)
  return `${personName(person)}${role ? ` (${roleName(role)})` : ''}`
}
const referenceName = (reference?: string | WorkReference) => (typeof reference === 'object' ? reference.name || reference.code || 'Not set' : 'Not set')
const text = (value?: string, empty = 'Not added yet') => {
  const clean = value?.trim()
  if (!clean) return empty
  if (clean === 'Saved in MongoDB and rendered from the /api/tasks response.') return 'This task appears correctly in the task management list.'
  if (clean === 'Task is visible in the task list with assignee, status, priority, and due date.') return 'You can see this task in the list with owner, status, priority, and due date.'
  return clean
}
const dateText = (value?: string) =>
  value
    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
    : 'No date set'
const isOverdue = (task: Task) => Boolean(task.dueDate && task.status !== 'Done' && new Date(task.dueDate).getTime() < Date.now())
const statusVariant = (status: string) => (status === 'Done' ? 'success' : status === 'Blocked' ? 'danger' : ['In Progress', 'Review', 'Testing'].includes(status) ? 'warning' : 'primary')
const priorityVariant = (priority: string) => (priority === 'Critical' || priority === 'High' ? 'danger' : priority === 'Medium' ? 'warning' : 'success')
const attachmentName = (file: TaskAttachment) => (file.originalName || file.key).replace(/^\.?\//, '')
const attachmentExtension = (file: TaskAttachment) => attachmentName(file).split('.').pop()?.toUpperCase() || 'FILE'
const attachmentIcon = (file: TaskAttachment) => file.contentType?.startsWith('image/') ? 'bx:image' : 'bx:paperclip'

const AttachmentDownloadList = ({ attachments }: { attachments?: TaskAttachment[] }) => (
  attachments?.length ? (
    <div className="attachment-list">
      {attachments.map((file) => (
        <div className="attachment-row" key={file.key}>
          <span className="attachment-icon">
            <IconifyIcon icon={attachmentIcon(file)} />
          </span>
          <span className="attachment-meta">
            <span className="attachment-name" title={attachmentName(file)}>{attachmentName(file)}</span>
            <span className="attachment-detail">{attachmentExtension(file)}{file.size ? ` · ${formatFileSize(file.size)}` : ''}</span>
          </span>
          {file.url ? (
            <a className="btn btn-sm btn-outline-primary text-nowrap" href={file.url} target="_blank" rel="noreferrer">
              <IconifyIcon icon="bx:download" className="me-1" />
              Download
            </a>
          ) : (
            <Button size="sm" variant="outline-secondary" disabled className="text-nowrap">Unavailable</Button>
          )}
        </div>
      ))}
    </div>
  ) : (
    <span className="text-muted">No attachments</span>
  )
)

const TaskDetail = () => {
  const { taskId } = useParams()
  const token = useAuthStore((state) => state.token)
  const currentUser = useAuthStore((state) => state.user)
  const [task, setTask] = useState<Task>()
  const [note, setNote] = useState({ title: '', description: '', attachments: [] as TaskAttachment[] })
  const [submission, setSubmission] = useState({ description: '', attachments: [] as TaskAttachment[] })
  const [showNoteModal, setShowNoteModal] = useState(false)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [reviewSaving, setReviewSaving] = useState(false)
  const [submissionUploading, setSubmissionUploading] = useState(false)
  const [submissionUploadProgress, setSubmissionUploadProgress] = useState(0)
  const [submissionUploadFailed, setSubmissionUploadFailed] = useState(false)
  const [reviewComment, setReviewComment] = useState('')
  const [uploadingNote, setUploadingNote] = useState(false)
  const [uploadNoteProgress, setUploadNoteProgress] = useState(0)
  const [uploadNoteFailed, setUploadNoteFailed] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!token || !taskId) return
    setLoading(true)
    setError('')
    apiFetch<{ data: Task }>(`/tasks/${taskId}`, { token })
      .then((taskRes) => {
        setTask(taskRes.data)
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Unable to load task'))
      .finally(() => setLoading(false))
  }, [taskId, token])

  const addNote = async (event: FormEvent) => {
    event.preventDefault()
    if (!token || !taskId || !note.title.trim() || !note.description.trim()) return
    if (uploadingNote) {
      toast.error('Please wait until attachments finish uploading before saving the note.')
      return
    }
    if (uploadNoteFailed) {
      toast.error('Attachment upload failed. Please upload the file again before saving the note.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const res = await apiFetch<{ data: Task }>(`/tasks/${taskId}/notes`, {
        method: 'POST',
        token,
        body: JSON.stringify(note),
      })
      setTask(res.data)
      setNote({ title: '', description: '', attachments: [] })
      setShowNoteModal(false)
      setUploadNoteFailed(false)
      setUploadNoteProgress(0)
      toast.success('Task note added')
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Unable to save note'
      toast.error(message)
    } finally {
      setSaving(false)
    }
  }

  const uploadNoteFiles = async (files: UploadFileType[]) => {
    if (!token || !files.length) return
    setUploadingNote(true)
    setUploadNoteProgress(0)
    setUploadNoteFailed(false)
    setError('')
    try {
      const attachments = await uploadMultipartFiles<TaskAttachment>(files, token, setUploadNoteProgress)
      setNote((value) => ({ ...value, attachments: [...value.attachments, ...attachments] }))
    } catch (e) {
      setUploadNoteFailed(true)
      toast.error(e instanceof Error ? e.message : 'Unable to upload note attachments')
    } finally {
      setUploadingNote(false)
    }
  }

  const uploadSubmissionFiles = async (files: UploadFileType[]) => {
    if (!token || !files.length) return
    setSubmissionUploading(true)
    setSubmissionUploadProgress(0)
    setSubmissionUploadFailed(false)
    setError('')
    try {
      const attachments = await uploadMultipartFiles<TaskAttachment>(files, token, setSubmissionUploadProgress)
      setSubmission((value) => ({ ...value, attachments: [...value.attachments, ...attachments] }))
    } catch (e) {
      setSubmissionUploadFailed(true)
      toast.error(e instanceof Error ? e.message : 'Unable to upload submission attachments')
    } finally {
      setSubmissionUploading(false)
    }
  }

  const canAddTaskNote = Boolean(
    task
    && !['admin', 'superadmin'].includes(currentUser?.role || '')
    && task.status !== 'Review'
    && task.status !== 'Done'
    && [task.createdBy, task.accountableOwner, task.assignee, ...(task.collaborators || [])]
      .some((person) => personId(person) === currentUser?._id),
  )
  const canEditTask = Boolean(
    task
    && !['admin', 'superadmin'].includes(currentUser?.role || '')
    && task.status !== 'Done'
    && [task.createdBy, task.accountableOwner].some((person) => personId(person) === currentUser?._id),
  )
  const latestSubmission = task?.reviewSubmissions?.[task.reviewSubmissions.length - 1]
  const hasPendingSubmission = Boolean(latestSubmission && (!latestSubmission.decision || latestSubmission.decision === 'pending'))
  const selfAssignedProjectTask = Boolean(task?.project && personId(task.createdBy) === personId(task.assignee))
  const canSubmitForReview = Boolean(!['admin', 'superadmin'].includes(currentUser?.role || '') && task && !selfAssignedProjectTask && task.status !== 'Done' && (task.status !== 'Review' || !hasPendingSubmission) && personId(task.assignee) === currentUser?._id)
  const canDecline = Boolean(
    task
    && !['admin', 'superadmin'].includes(currentUser?.role || '')
    && task.status === 'Review'
    && hasPendingSubmission
    && personId(task.project ? task.createdBy : task.accountableOwner) === currentUser?._id
    && personId(task.assignee) !== currentUser?._id,
  )
  const canApprove = canDecline && personId(latestSubmission?.submittedBy) !== currentUser?._id
  const latestReviewRejection = task?.reviewRejections?.length
    ? task.reviewRejections[task.reviewRejections.length - 1]
    : undefined
  const reviewTimeline = (task?.reviewSubmissions || [])
    .flatMap((submission) => {
      const events = [{ type: 'submission', occurredAt: submission.submittedAt, submission }]
      if (submission.decision && submission.decision !== 'pending') {
        events.push({ type: 'decision', occurredAt: submission.decidedAt, submission })
      }
      return events
    })
    .sort((a, b) => new Date(b.occurredAt || 0).getTime() - new Date(a.occurredAt || 0).getTime())
  const activityItems = task ? [
    ...(task.activity || [])
      .filter((item) => {
        if (item.type === 'created' && task.assignments?.length) return false
        if (item.type === 'reassigned' && task.assignments?.some((assignment) => assignment.action === 'reassigned')) return false
        if (item.type === 'delegated' && task.parentTask && task.assignments?.some((assignment) => assignment.action === 'delegated')) return false
        return true
      })
      .map((item) => ({
        ...item,
        details: item.details && !/[a-f\d]{24}/i.test(item.details) ? item.details : undefined,
      })),
    ...(task.assignments || []).map((assignment) => ({
      _id: `assignment-${assignment._id}`,
      type: assignment.action === 'assigned' ? 'created-and-assigned' : assignment.action,
      actor: assignment.actor,
      createdAt: assignment.createdAt,
      details: assignment.action === 'reassigned'
        ? `Reassigned from ${personLabel(assignment.previousAssignee)} to ${personLabel(assignment.assignee)}`
        : assignment.action === 'delegated'
          ? `Delegated to ${personLabel(assignment.assignee)}${task.parentTask?.title ? ` from "${task.parentTask.title}"` : ''}`
          : `Assigned to ${personLabel(assignment.assignee)}`,
    })),
  ].sort((a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0)) : []

  const changeReviewStatus = async (status: 'Done') => {
    if (!token || !taskId) return
    setReviewSaving(true)
    setError('')
    try {
      const response = await apiFetch<{ data: Task }>(`/tasks/${taskId}`, {
        method: 'PATCH',
        token,
        body: JSON.stringify({ status, approvalComment: reviewComment.trim() }),
      })
      setTask(response.data)
      setReviewComment('')
      toast.success('Task approved and completed')
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Unable to update review status'
      toast.error(message)
    } finally {
      setReviewSaving(false)
    }
  }

  const submitForApproval = async (event: FormEvent) => {
    event.preventDefault()
    if (!token || !taskId || !submission.description.trim()) return
    if (submissionUploading) {
      toast.error('Please wait until attachments finish uploading before submitting.')
      return
    }
    if (submissionUploadFailed) {
      toast.error('Attachment upload failed. Please upload the file again before submitting.')
      return
    }
    setReviewSaving(true)
    setError('')
    try {
      const response = await apiFetch<{ data: Task }>(`/tasks/${taskId}/submissions`, {
        method: 'POST',
        token,
        body: JSON.stringify(submission),
      })
      setTask(response.data)
      setSubmission({ description: '', attachments: [] })
      setSubmissionUploadProgress(0)
      toast.success('Task submitted for approval')
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Unable to submit task for approval'
      toast.error(message)
    } finally {
      setReviewSaving(false)
    }
  }

  const declineReview = async (event: FormEvent) => {
    event.preventDefault()
    if (!token || !taskId || !reviewComment.trim()) {
      toast.error('Add a note explaining what needs to be completed before declining.')
      return
    }
    setReviewSaving(true)
    setError('')
    try {
      const response = await apiFetch<{ data: Task }>(`/tasks/${taskId}/reject`, {
        method: 'POST',
        token,
        body: JSON.stringify({ comment: reviewComment.trim() }),
      })
      setTask(response.data)
      setReviewComment('')
      toast.success('Task declined with review notes')
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Unable to decline task'
      toast.error(message)
    } finally {
      setReviewSaving(false)
    }
  }

  return (
    <>
      <PageBreadcrumb subName="Task Management" title={task?.title || 'Task Detail'} />
      <PageMetaData title={task?.title || 'Task Detail'} />
      {error && <Alert variant="danger">{error}</Alert>}
      {loading && (
        <div className="text-center py-5">
          <Spinner className="spinner-border-sm me-2" tag="span" />
          <span className="text-muted">Loading task...</span>
        </div>
      )}
      {task && (
        <>
          <div className="d-flex justify-content-between align-items-center gap-3 flex-wrap mb-3">
            <div>
              <h3 className="mb-1">{task.title}</h3>
              <div className="text-muted">{task.ticketNumber ? `${task.ticketNumber} · ` : ''}Assignee: {personName(task.assignee)}</div>
            </div>
            <div className="d-flex gap-2">
              {canEditTask && <Link to={`/tasks/${task._id}/edit`} className="btn btn-primary">Update</Link>}
              <Link to="/tasks/all" className="btn btn-outline-secondary">
                Back
              </Link>
            </div>
          </div>

          <Row className="g-3">
            <Col xl={8}>
              <Card>
                <CardBody>
                  <div className="d-flex justify-content-between align-items-start gap-3 flex-wrap mb-4">
                    <h4 className="card-title mb-0">Task Summary</h4>
                    <div className="d-flex gap-2 flex-wrap">
                      {task.ticketNumber && <Badge bg="light" text="dark">{task.ticketNumber}</Badge>}
                      <Badge bg={statusVariant(task.status)}>{taskStatusLabel(task.status)}</Badge>
                      <Badge bg={priorityVariant(task.priority)}>{task.priority} priority</Badge>
                      {isOverdue(task) && <Badge bg="danger">Exceeded Deadline</Badge>}
                    </div>
                  </div>

                  <div className="mb-4">
                    <div className="fw-semibold mb-1">Scope of work</div>
                    <div className="text-muted">{text(task.description)}</div>
                  </div>

                  <div className="mb-4">
                    <div className="fw-semibold mb-1">Acceptance criteria</div>
                    <div className="text-muted">{text(task.acceptanceCriteria)}</div>
                  </div>

                  <Row className="g-3 mb-4">
                    <Col md={6} lg={3}>
                      <div className="small text-muted">Assignee</div>
                      <div className="fw-semibold">{personName(task.assignee)}</div>
                    </Col>
                    <Col md={6} lg={3}>
                      <div className="small text-muted">Accountable owner</div>
                      <div className="fw-semibold">{personName(task.accountableOwner)}</div>
                    </Col>
                    <Col md={6} lg={3}>
                      <div className="small text-muted">Deadline</div>
                      <div className="fw-semibold text-nowrap">{dateText(task.dueDate)}</div>
                    </Col>
                    <Col md={6} lg={3}>
                      <div className="small text-muted">Estimated effort</div>
                      <div className="fw-semibold">{text(task.estimate)}</div>
                    </Col>
                    <Col md={6} lg={3}>
                      <div className="small text-muted">Project</div>
                      <div className="fw-semibold">{typeof task.project === 'object' ? referenceName(task.project) : text(task.projectEpic)}</div>
                    </Col>
                    <Col md={6} lg={3}>
                      <div className="small text-muted">Department</div>
                      <div className="fw-semibold">{referenceName(task.department)}</div>
                    </Col>
                    <Col md={6} lg={3}>
                      <div className="small text-muted">Milestone</div>
                      <div className="fw-semibold">{referenceName(task.milestone)}</div>
                    </Col>
                  </Row>

                  <div className="border-top pt-3">
                    <Row className="g-3">
                      <Col md={6}>
                      <div className="small text-muted">Created by</div>
                        <div>{personName(task.createdBy)}</div>
                      </Col>
                      <Col md={6}>
                      <div className="small text-muted">Created on</div>
                        <div className="text-nowrap">{dateText(task.createdAt)}</div>
                      </Col>
                      <Col md={6}>
                        <div className="small text-muted">Dependencies or blockers</div>
                        <div>{text(task.dependenciesBlockers, 'No blockers')}</div>
                      </Col>
                      <Col md={6}>
                        <div className="small text-muted">Internal notes</div>
                        <div>{text(task.technicalNotes)}</div>
                      </Col>
                      <Col xs={12}>
                        <div className="small text-muted">Definition of done</div>
                        <div>{text(task.definitionOfDone)}</div>
                      </Col>
                      <Col xs={12}>
                        <div className="small text-muted mb-2">Tags</div>
                        <div className="d-flex gap-2 flex-wrap">
                          {task.labels?.length ? task.labels.map((label) => <Badge bg="secondary" className="rounded-pill" key={label}>{label}</Badge>) : <span className="text-muted">No tags</span>}
                        </div>
                      </Col>
                      <Col xs={12}>
                        <div className="small text-muted mb-1">Collaborators</div>
                        <div>{task.collaborators?.length ? task.collaborators.map((person) => personName(person)).join(', ') : 'None'}</div>
                      </Col>
                      <Col xs={12}>
                        <div className="small text-muted mb-1">Additional viewers</div>
                        <div>{task.accessUsers?.length ? task.accessUsers.map((person) => personName(person)).join(', ') : 'None'}</div>
                      </Col>
                      {task.parentTask && (
                        <Col xs={12}>
                          <div className="small text-muted mb-1">Delegated from</div>
                          <Link to={`/tasks/${task.parentTask._id}`}>{task.parentTask.ticketNumber || task.parentTask.title || 'Parent task'}</Link>
                        </Col>
                      )}
                      <Col xs={12}>
                        <div className="small text-muted mb-2">Attachments</div>
                        <AttachmentDownloadList attachments={task.attachments} />
                      </Col>
                    </Row>
                  </div>
                </CardBody>
              </Card>
              <Card>
                <CardBody>
                  <div className="d-flex align-items-center justify-content-between gap-2 mb-3">
                    <h4 className="card-title mb-0">Notes</h4>
                    <Button
                      type="button"
                      size="sm"
                      disabled={!canAddTaskNote}
                      title={task.status === 'Done' ? 'Completed tasks cannot be edited' : task.status === 'Review' ? 'Notes are locked while the task is awaiting approval' : canAddTaskNote ? 'Add a task note' : 'Only the task owner, assignee, or collaborator can add notes'}
                      onClick={() => setShowNoteModal(true)}
                    >
                      <IconifyIcon icon="bx:plus" className="me-1" />Add note
                    </Button>
                  </div>
                  {task.notes?.length ? (
                    <div className="position-relative border-start ps-3">
                      {[...task.notes].reverse().map((item) => (
                        <div className="position-relative pb-4" key={item._id}>
                          <span className="position-absolute bg-primary rounded-circle" style={{ width: 10, height: 10, left: -21, top: 6 }} />
                          <div className="d-flex justify-content-between gap-2 flex-wrap">
                            <strong><span className="text-muted fw-normal">Subject:</span> {item.title}</strong>
                            <span className="text-muted fs-13">{dateText(item.createdAt)}</span>
                          </div>
                          <div className="text-muted fs-13 mb-2">
                            {personName(item.createdBy)}
                            {personRole(item.createdBy) && <Badge bg="light" text="dark" className="ms-2">{personRole(item.createdBy)}</Badge>}
                          </div>
                          <div className="mb-2">{item.description}</div>
                          {!!item.attachments?.length && <AttachmentDownloadList attachments={item.attachments} />}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <Alert variant="info" className="mb-0">No notes yet</Alert>
                  )}
                </CardBody>
              </Card>
            </Col>
            <Col xl={4}>
              {task.status !== 'Done' && (
              <Card>
                <CardBody>
                  <h4 className="card-title mb-2">Completion approval</h4>
                  {selfAssignedProjectTask && <Alert variant="warning" className="py-2 fs-13">The creator must reassign this task before it can be submitted or reviewed.</Alert>}
                  {task.status === 'Review' && !hasPendingSubmission ? (
                    <Alert variant="warning" className="py-2 fs-13">The assignee must submit the completed work before it can be reviewed.</Alert>
                  ) : task.status === 'Review' ? (
                    <div className="text-muted fs-13 mb-3">Submitted by {personName(task.submittedForReviewBy)} {task.submittedForReviewAt ? `on ${dateText(task.submittedForReviewAt)}` : ''}.</div>
                  ) : (
                    <div className="text-muted fs-13 mb-3">The assignee submits completed work for {task.project ? 'task creator' : 'accountable owner'} approval.</div>
                  )}
                  {task.status !== 'Review' && task.status !== 'Done' && latestReviewRejection && (
                    <Alert variant="warning" className="py-2 fs-13">
                      <div className="fw-semibold">Latest decline note</div>
                      <div>{latestReviewRejection.comment}</div>
                    </Alert>
                  )}
                  {canDecline && (
                    <Form onSubmit={declineReview}>
                      <Form.Group className="mb-3">
                        <Form.Label>Approval or decline message</Form.Label>
                        <Form.Control
                          as="textarea"
                          rows={3}
                          value={reviewComment}
                          onChange={(event) => setReviewComment(event.target.value)}
                          placeholder="Explain what the assignee must complete before resubmitting"
                        />
                        <Form.Text className="text-muted">Optional when approving and required when declining. Review decisions do not accept attachments.</Form.Text>
                      </Form.Group>
                      <div className="d-flex gap-2 flex-wrap">
                        {canApprove && <Button type="button" variant="success" onClick={() => changeReviewStatus('Done')} disabled={reviewSaving}>{reviewSaving ? 'Saving...' : 'Approve completion'}</Button>}
                        <Button type="submit" variant="outline-danger" disabled={reviewSaving}>Decline with note</Button>
                      </div>
                    </Form>
                  )}
                </CardBody>
              </Card>
              )}
              {(canSubmitForReview || Boolean(task.reviewSubmissions?.length)) && (
                <Card>
                  <CardBody>
                    <div className="d-flex align-items-center gap-2 mb-2">
                      <h4 className="card-title mb-0">Task submission</h4>
                      {task.status === 'Done' && <Badge bg="success">Task done</Badge>}
                    </div>
                    {latestReviewRejection && task.status !== 'Review' && task.status !== 'Done' && (
                      <Alert variant="danger" className="py-2 fs-13">
                        <div className="fw-semibold">Submission declined</div>
                        <div>{latestReviewRejection.comment}</div>
                        {latestReviewRejection.rejectedAt && <div className="mt-1 text-muted">Declined {dateText(latestReviewRejection.rejectedAt)}</div>}
                      </Alert>
                    )}
                    {canSubmitForReview && <>
                    <p className="text-muted fs-13">Describe the completed work and attach any proof the task owner needs to review.</p>
                    <Form onSubmit={submitForApproval}>
                      <Form.Group className="mb-3">
                        <Form.Label>Submission description</Form.Label>
                        <Form.Control required as="textarea" rows={3} value={submission.description} onChange={(event) => setSubmission({ ...submission, description: event.target.value })} placeholder="Summarise what was completed and anything the reviewer should verify" />
                      </Form.Group>
                      <Form.Group className="mb-3">
                        <DropzoneFormInput
                          label="Attachments (optional)"
                          labelClassName="form-label"
                          iconProps={{ icon: 'bx:cloud-upload', height: 28, width: 28 }}
                          text="Attach submission evidence"
                          textClassName="fs-5"
                          helpText={<span className="text-muted fs-13">PDF, DOC/DOCX, XLS/XLSX, PPT/PPTX, CSV, TXT, JPG/JPEG, PNG, WebP. Up to 5 files, 25 MB each.</span>}
                          showPreview={false}
                          onFileUpload={uploadSubmissionFiles}
                        />
                        {submissionUploading && (
                          <div className="text-muted fs-13 mt-2">
                            <div className="d-flex align-items-center gap-2 mb-1"><Spinner className="spinner-border-sm" tag="span" />{submissionUploadProgress === 100 ? 'Scanning and saving attachment...' : `Uploading attachment... ${submissionUploadProgress}%`}</div>
                            <div className="progress" style={{ height: 6 }}><div className="progress-bar" style={{ width: `${submissionUploadProgress}%` }} /></div>
                          </div>
                        )}
                        {!!submission.attachments.length && <div className="mt-2"><AttachmentDownloadList attachments={submission.attachments} /></div>}
                      </Form.Group>
                      <Button type="submit" variant="success" disabled={reviewSaving || submissionUploading}>
                        <IconifyIcon icon="bx:send" className="me-1" />{reviewSaving ? 'Submitting...' : 'Submit for approval'}
                      </Button>
                    </Form>
                    </>}
                    {!!task.reviewSubmissions?.length && (
                      <div className="border-top mt-4 pt-3">
                        <h5 className="fs-15 mb-3">Approval timeline</h5>
                        <div className="position-relative border-start ps-3">
                        {reviewTimeline.map((event) => {
                          const item = event.submission
                          const isDecision = event.type === 'decision'
                          const isApproved = item.decision === 'approved'
                          return (
                            <div className="position-relative pb-4" key={`${item._id}-${event.type}`}>
                              <span className={`position-absolute rounded-circle ${isDecision ? (isApproved ? 'bg-success' : 'bg-danger') : 'bg-primary'}`} style={{ width: 10, height: 10, left: -21, top: 6 }} />
                              {isDecision ? (
                                <>
                                  <div className={`fw-semibold text-${isApproved ? 'success' : 'danger'}`}>
                                    {isApproved ? 'Approved' : 'Declined'} by {personName(item.decidedBy)}
                                  </div>
                                  {item.decisionComment && <div className="mt-1">{item.decisionComment}</div>}
                                  <div className="text-muted fs-13 mt-1">{dateText(item.decidedAt)}</div>
                                </>
                              ) : (
                                <>
                                  <div className="d-flex justify-content-between gap-2 flex-wrap mb-1">
                                    <span className="fw-semibold">Submitted by {personName(item.submittedBy)}</span>
                                    <span className="text-muted fs-13">{dateText(item.submittedAt)}</span>
                                  </div>
                                  <div className="mb-2">{item.description}</div>
                                  {!!item.attachments?.length && <AttachmentDownloadList attachments={item.attachments} />}
                                  {(!item.decision || item.decision === 'pending') && (
                                    <div className="border-start border-3 border-info ps-3 mt-3 text-muted fs-13">
                                      Awaiting the task owner’s approval or decline message.
                                    </div>
                                  )}
                                </>
                              )}
                            </div>
                          )
                        })}
                        </div>
                      </div>
                    )}
                  </CardBody>
                </Card>
              )}
              <Card>
                <CardBody>
                  <h4 className="card-title mb-3">Activity</h4>
                  {activityItems.length ? (
                    <div className="position-relative border-start ps-3">
                      {activityItems.map((item) => (
                        <div className="position-relative pb-3" key={item._id}>
                          <span className="position-absolute bg-secondary rounded-circle" style={{ width: 8, height: 8, left: -20, top: 6 }} />
                          <div className="fw-semibold text-capitalize">{item.type.replaceAll('-', ' ')}</div>
                          <div className="text-muted fs-13 d-flex align-items-center gap-2 flex-wrap">
                            <span>{personName(item.actor)}</span>
                            {personRole(item.actor) && <Badge bg="light" text="dark">{roleName(personRole(item.actor))}</Badge>}
                            <span>· {dateText(item.createdAt)}</span>
                          </div>
                          {item.details && <div className="fs-13">{item.details}</div>}
                        </div>
                      ))}
                    </div>
                  ) : <span className="text-muted">No activity yet</span>}
                </CardBody>
              </Card>
            </Col>
          </Row>
          <Modal show={showNoteModal} onHide={() => !saving && setShowNoteModal(false)} centered size="lg">
            <Form onSubmit={addNote}>
              <Modal.Header closeButton={!saving}>
                <Modal.Title>Add note</Modal.Title>
              </Modal.Header>
              <Modal.Body>
                <Form.Group className="mb-3">
                  <Form.Label>Subject</Form.Label>
                  <Form.Control required placeholder="What is required or blocking this task?" value={note.title} onChange={(event) => setNote({ ...note, title: event.target.value })} />
                  <Form.Text className="text-muted">For example: a requirement, blocker, or progress update.</Form.Text>
                </Form.Group>
                <Form.Group className="mb-3">
                  <Form.Label>Description</Form.Label>
                  <Form.Control required as="textarea" rows={5} value={note.description} onChange={(event) => setNote({ ...note, description: event.target.value })} />
                </Form.Group>
                <Form.Group>
                  <DropzoneFormInput
                    label="Attachments (optional)"
                    labelClassName="form-label"
                    iconProps={{ icon: 'bx:cloud-upload', height: 28, width: 28 }}
                    text="Attach files"
                    textClassName="fs-5"
                    helpText={<span className="text-muted fs-13">PDF, DOC/DOCX, XLS/XLSX, PPT/PPTX, CSV, TXT, JPG/JPEG, PNG, WebP. Up to 5 files, 25 MB each.</span>}
                    showPreview={false}
                    onFileUpload={uploadNoteFiles}
                  />
                  {uploadingNote && (
                    <div className="text-muted fs-13 mt-2">
                      <div className="d-flex align-items-center gap-2 mb-1">
                        <Spinner className="spinner-border-sm" tag="span" />
                        <span>{uploadNoteProgress === 100 ? 'Scanning and saving attachment...' : `Uploading attachment... ${uploadNoteProgress}%`}</span>
                      </div>
                      <div className="progress" style={{ height: 6 }}>
                        <div className="progress-bar" style={{ width: `${uploadNoteProgress}%` }} />
                      </div>
                    </div>
                  )}
                  {!!note.attachments.length && <div className="mt-2"><AttachmentDownloadList attachments={note.attachments} /></div>}
                </Form.Group>
              </Modal.Body>
              <Modal.Footer>
                <Button type="button" variant="light" onClick={() => setShowNoteModal(false)} disabled={saving}>Cancel</Button>
                <Button type="submit" disabled={saving || uploadingNote}>{uploadingNote ? 'Uploading...' : saving ? 'Saving...' : 'Add note'}</Button>
              </Modal.Footer>
            </Form>
          </Modal>
        </>
      )}
    </>
  )
}

export default TaskDetail
