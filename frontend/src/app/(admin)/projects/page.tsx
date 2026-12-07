import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Alert, Button, Card, CardBody, Col, Form, Modal, Row, Table } from 'react-bootstrap'
import { Link, useParams } from 'react-router-dom'
import ReactApexChart from 'react-apexcharts'
import ReactSelect from 'react-select'
import IconifyIcon from '@/components/wrappers/IconifyIcon'
import InfoTooltip from '@/components/InfoTooltip'
import ProjectMeetings from '@/components/ProjectMeetings'
import DropzoneFormInput from '@/components/form/DropzoneFormInput'
import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import PageMetaData from '@/components/PageTitle'
import { apiFetch } from '@/helpers/api'
import { uploadMultipartFiles } from '@/helpers/upload'
import { taskStatusLabel } from '@/utils/taskStatus'
import { useAuthStore } from '@/store/authStore'
import type { UserType } from '@/types/auth'
import type { UploadFileType } from '@/types/component-props'

type Attachment = { key: string; originalName?: string; url?: string; checksum?: string; attachmentToken?: string }
type ProjectDepartment = { _id: string; name: string }
type Project = { _id: string; name: string; code: string; description?: string; department?: ProjectDepartment; departments?: ProjectDepartment[]; owner?: UserType; members?: UserType[]; viewers?: UserType[]; attachments?: Attachment[] }
type Milestone = { _id: string; name: string; project?: { _id: string }; dueDate?: string; status: string; submittedBy?: string; reviewRejections?: { _id: string; comment: string; rejectedAt?: string }[] }
type Task = { _id: string; ticketNumber?: string; title: string; status: string; dueDate?: string; createdBy?: { name: string }; assignee?: { name: string }; milestone?: { _id: string; name?: string } }
type Summary = { total: number; completed: number; open: number; overdue: number; completedOnTime: number; completedLate: number; assignees: { _id: string; name: string; role: string }[]; milestoneCount: number; milestoneProgress: { milestone: string; total: number; completed: number; percent: number }[]; projectProgress: number }
type PersonOption = { value: string; label: string }

function AddProjectTeam({ project, token, onSaved }: { project: Project; token?: string; onSaved: (project: Project) => void }) {
  const [open, setOpen] = useState(false)
  const [options, setOptions] = useState<PersonOption[]>([])
  const [members, setMembers] = useState<PersonOption[]>([])
  const [viewers, setViewers] = useState<PersonOption[]>([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const show = async () => {
    setOpen(true); setLoading(true); setError(''); setMembers([]); setViewers([])
    try {
      const result = await apiFetch<{ data: { _id: string; name: string; role: string }[] }>(`/projects/${project._id}/collaborator-team`, { token })
      setOptions(result.data.map((person) => ({ value: person._id, label: `${person.name} (${person.role})` })))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to load your team') }
    finally { setLoading(false) }
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setSaving(true); setError('')
    try {
      const result = await apiFetch<{ data: Project }>(`/projects/${project._id}/collaborator-team`, { method: 'POST', token, body: JSON.stringify({ members: members.map((person) => person.value), viewers: viewers.map((person) => person.value) }) })
      setOpen(false); onSaved(result.data)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to add project people') }
    finally { setSaving(false) }
  }
  return <><Button size="sm" variant="outline-primary" onClick={() => void show()}>Add my team</Button><Modal show={open} onHide={() => !saving && setOpen(false)} centered><Form onSubmit={submit}><Modal.Header closeButton><Modal.Title>Add project people</Modal.Title></Modal.Header><Modal.Body>{error && <Alert variant="danger">{error}</Alert>}<p className="text-muted">Add active people from your reporting team. Collaborators can work on the project and add their own team; viewers have read-only project access.</p><Form.Group className="mb-3" controlId="project-team-members"><Form.Label>Collaborators</Form.Label><ReactSelect<PersonOption, true> inputId="project-team-members" isMulti isDisabled={loading || saving} options={options.filter((option) => !viewers.some((viewer) => viewer.value === option.value))} value={members} onChange={(values) => setMembers([...values])} /></Form.Group><Form.Group controlId="project-team-viewers"><Form.Label>Viewers</Form.Label><ReactSelect<PersonOption, true> inputId="project-team-viewers" isMulti isDisabled={loading || saving} options={options.filter((option) => !members.some((member) => member.value === option.value))} value={viewers} onChange={(values) => setViewers([...values])} /></Form.Group>{!loading && !options.length && !error && <p className="text-muted mt-3 mb-0">No additional eligible team members are available.</p>}</Modal.Body><Modal.Footer><Button type="button" variant="light" disabled={saving} onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" disabled={loading || saving || !members.length && !viewers.length}>{saving ? 'Adding…' : 'Add people'}</Button></Modal.Footer></Form></Modal></>
}

function EditProject({ project, token, onSaved, onCancel }: { project: Project; token?: string; onSaved: (project: Project) => void; onCancel: () => void }) {
  const [people, setPeople] = useState<PersonOption[]>([])
  const [departmentOptions, setDepartmentOptions] = useState<PersonOption[]>([])
  const [departments, setDepartments] = useState<PersonOption[]>((project.departments?.length ? project.departments : project.department ? [project.department] : []).map((department) => ({ value: department._id, label: department.name })))
  const [members, setMembers] = useState<PersonOption[]>((project.members || []).map((person) => ({ value: person._id, label: person.name })))
  const [viewers, setViewers] = useState<PersonOption[]>((project.viewers || []).map((person) => ({ value: person._id, label: person.name })))
  const [attachments, setAttachments] = useState<Attachment[]>(project.attachments || [])
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [uploadFailed, setUploadFailed] = useState(false)
  const uploadingRef = useRef(false)
  const updateRequestRef = useRef<{ body: string; key: string } | undefined>(undefined)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    apiFetch<{ data: { _id: string; name: string; role: string }[] }>('/projects/people', { token })
      .then((result) => setPeople(result.data.filter((person) => person._id !== project.owner?._id).map((person) => ({ value: person._id, label: `${person.name} (${person.role})` }))))
      .catch((cause) => setError(cause instanceof Error ? cause.message : 'Unable to load project people'))
      .finally(() => setLoading(false))
  }, [token, project.owner?._id])
  useEffect(() => {
    apiFetch<{ data: ProjectDepartment[] }>('/projects/departments', { token })
      .then((result) => setDepartmentOptions(result.data.map((department) => ({ value: department._id, label: department.name }))))
      .catch((cause) => setError(cause instanceof Error ? cause.message : 'Unable to load departments'))
  }, [token])
  const uploadFiles = async (files: UploadFileType[], replaceKey?: string) => {
    if (!token || !files.length) return
    if (uploadingRef.current) { setError('Wait for the current upload to finish.'); return }
    if (!replaceKey && attachments.length + files.length > 10) { setError('A project can have up to 10 attachments.'); return }
    uploadingRef.current = true
    setUploading(true); setUploadFailed(false); setUploadProgress(0); setError('')
    try {
      const uploaded = await uploadMultipartFiles<Attachment>(files, token, setUploadProgress)
      if (replaceKey && uploaded.length !== 1) throw new Error('Unable to replace the attachment')
      setAttachments((current) => replaceKey ? current.map((file) => file.key === replaceKey ? uploaded[0] : file) : [...current, ...uploaded])
    } catch (cause) {
      setUploadFailed(true)
      setError(cause instanceof Error ? cause.message : 'Unable to upload attachments')
    } finally { uploadingRef.current = false; setUploading(false) }
  }
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (uploadingRef.current || uploadFailed) { setError(uploadFailed ? 'Please retry or dismiss the failed upload.' : 'Wait for attachments to finish uploading.'); return }
    const data = new FormData(event.currentTarget)
    if (!departments.some((department) => department.value === project.department?._id)) { setError('Keep the original department selected.'); return }
    const memberIds = members.map((person) => person.value)
    const viewerIds = viewers.map((person) => person.value)
    const sameIds = (a: string[], b: string[]) => [...a].sort().join(',') === [...b].sort().join(',')
    const changedPeople = !sameIds(memberIds, (project.members || []).map((person) => person._id)) || !sameIds(viewerIds, (project.viewers || []).map((person) => person._id))
    const changedAttachments = !sameIds(attachments.map((file) => file.key), (project.attachments || []).map((file) => file.key))
    const changedDepartments = !sameIds(departments.map((department) => department.value), (project.departments?.length ? project.departments : project.department ? [project.department] : []).map((department) => department._id))
    setSaving(true); setError('')
    try {
      const body = JSON.stringify({ name: data.get('name'), description: data.get('description'), ...(changedDepartments ? { departments: departments.map((department) => department.value) } : {}), ...(changedPeople ? { members: memberIds, viewers: viewerIds } : {}), ...(changedAttachments ? { attachments } : {}) })
      if (updateRequestRef.current?.body !== body) {
        const bytes = crypto.getRandomValues(new Uint8Array(16))
        updateRequestRef.current = { body, key: Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('') }
      }
      const result = await apiFetch<{ data: Project }>(`/projects/${project._id}`, { method: 'PATCH', token, headers: { 'Idempotency-Key': updateRequestRef.current.key }, body })
      updateRequestRef.current = undefined
      onSaved(result.data)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to update project') }
    finally { setSaving(false) }
  }
  const options = [...new Map([...people, ...members, ...viewers].map((person) => [person.value, person])).values()]
  return <Form onSubmit={save} className="mt-4 border-top pt-4">
    {error && <Alert variant="danger" role="alert">{error}</Alert>}
    <Row className="g-3">
      <Form.Group as={Col} md={6} controlId="edit-project-name"><Form.Label>Project name</Form.Label><Form.Control name="name" defaultValue={project.name} maxLength={120} required /></Form.Group>
      <Form.Group as={Col} md={6} controlId="edit-project-departments"><Form.Label>Departments</Form.Label><ReactSelect<PersonOption, true> inputId="edit-project-departments" isMulti value={departments} options={[...new Map([...departmentOptions, ...departments].map((department) => [department.value, department])).values()]} onChange={(selected) => setDepartments([...selected])} classNamePrefix="react-select" /><Form.Text>The original department remains the primary department for existing and new project tasks.</Form.Text></Form.Group>
      <Form.Group as={Col} xs={12} controlId="edit-project-description"><Form.Label>Description</Form.Label><Form.Control as="textarea" rows={4} name="description" defaultValue={project.description || ''} maxLength={2000} /></Form.Group>
      <Form.Group as={Col} xs={12} controlId="edit-project-members"><Form.Label>Collaborators</Form.Label><ReactSelect<PersonOption, true> inputId="edit-project-members" isMulti isDisabled={loading} options={options.filter((person) => !viewers.some((viewer) => viewer.value === person.value))} value={members} onChange={(selected) => setMembers([...selected])} classNamePrefix="react-select" /></Form.Group>
      <Form.Group as={Col} xs={12} controlId="edit-project-viewers"><Form.Label>Viewers</Form.Label><ReactSelect<PersonOption, true> inputId="edit-project-viewers" isMulti isDisabled={loading} options={options.filter((person) => !members.some((member) => member.value === person.value))} value={viewers} onChange={(selected) => setViewers([...selected])} classNamePrefix="react-select" /></Form.Group>
      <Col xs={12}>
        <DropzoneFormInput label="Project attachments" labelClassName="fs-14 mb-1" iconProps={{ icon: 'bx:cloud-upload', height: 34, width: 34 }} text="Drag & drop files here, or browse" helpText={<span className="text-muted fs-13">Up to 5 files per upload, 10 MB each; 10 files per project.</span>} showPreview={false} onFileUpload={uploadFiles} />
        {uploading && <p role="status" className="text-muted mt-2 mb-0">Uploading attachments… {uploadProgress}%</p>}
        {uploadFailed && <Button type="button" variant="link" className="px-0" onClick={() => { setUploadFailed(false); setError('') }}>Continue without the failed upload</Button>}
        {attachments.length > 0 && <div className="attachment-list mt-3">{attachments.map((file) => <div className="attachment-row" key={file.key}><span className="attachment-icon"><IconifyIcon icon="bx:paperclip" /></span><span className="attachment-meta"><span className="attachment-name">{file.originalName || 'Attachment'}</span></span><label className={`btn btn-sm btn-outline-primary mb-0${uploading || saving ? ' disabled' : ''}`}>Replace<input type="file" className="visually-hidden" disabled={uploading || saving} aria-label={`Replace ${file.originalName || 'attachment'}`} onChange={(event) => { const selected = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (selected) void uploadFiles([selected], file.key) }} /></label><Button type="button" variant="link" className="attachment-remove" disabled={uploading || saving} onClick={() => setAttachments((current) => current.filter((item) => item.key !== file.key))} aria-label={`Remove ${file.originalName || 'attachment'}`}><IconifyIcon icon="bx:x" /></Button></div>)}</div>}
        <Form.Text>Replacements and removals take effect when you save the project.</Form.Text>
      </Col>
    </Row>
    <div className="d-flex gap-2 mt-4"><Button type="submit" disabled={saving || loading || uploading}>{saving ? 'Saving…' : 'Save changes'}</Button><Button variant="outline-secondary" type="button" disabled={saving || uploading} onClick={onCancel}>Cancel</Button></div>
  </Form>
}

export default function ProjectTracking() {
  const token = useAuthStore((state) => state.token)
  const user = useAuthStore((state) => state.user)
  const { projectId = '' } = useParams()
  const [project, setProject] = useState<Project>()
  const [milestones, setMilestones] = useState<Milestone[]>([])
  const [page, setPage] = useState(1)
  const [tasks, setTasks] = useState<Task[]>([])
  const [summary, setSummary] = useState<Summary>()
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadingTasks, setLoadingTasks] = useState(false)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const [message, setMessage] = useState('')
  const [updatingMilestone, setUpdatingMilestone] = useState('')
  const [decliningMilestone, setDecliningMilestone] = useState<Milestone>()
  const [declineComment, setDeclineComment] = useState('')
  useEffect(() => {
    Promise.all([apiFetch<{ data: Project }>(`/projects/${encodeURIComponent(projectId)}`, { token }), apiFetch<{ data: Milestone[] }>(`/projects/milestones?project=${encodeURIComponent(projectId)}`, { token }), apiFetch<{ data: Summary }>(`/tasks/project/${encodeURIComponent(projectId)}/summary`, { token })])
      .then(([projectData, milestoneData, summaryData]) => { setProject(projectData.data); setMilestones(milestoneData.data); setSummary(summaryData.data) })
      .catch((cause) => setError(cause instanceof Error ? cause.message : 'Unable to load projects'))
      .finally(() => setLoading(false))
  }, [token, projectId])
  useEffect(() => {
    if (!projectId) return
    let active = true
    setLoadingTasks(true); setError(''); setTasks([]); setTotal(0)
    apiFetch<{ data: Task[]; meta: { total: number } }>(`/tasks?project=${encodeURIComponent(projectId)}&page=${page}`, { token })
      .then((result) => { if (active) { setTasks(result.data); setTotal(result.meta.total) } })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'Unable to load project tasks') })
      .finally(() => { if (active) setLoadingTasks(false) })
    return () => { active = false }
  }, [token, projectId, page])
  const projectMilestones = milestones.filter((milestone) => milestone.project?._id === projectId)
  const isCollaborator = Boolean(user?._id && project?.members?.some((member) => member._id === user._id))
  const canSubmitMilestone = !['admin', 'superadmin'].includes(user?.role || '') && (project?.owner?._id === user?._id || isCollaborator)
  const changeMilestone = async (milestone: Milestone, action: 'submit' | 'approve' | 'decline', comment?: string) => {
    setUpdatingMilestone(milestone._id); setError(''); setMessage('')
    try {
      const result = await apiFetch<{ data: Milestone }>(`/projects/milestones/${milestone._id}/${action}`, { method: 'POST', token, ...(action === 'decline' ? { body: JSON.stringify({ comment }) } : {}) })
      setMilestones((current) => current.map((item) => item._id === milestone._id ? result.data : item))
      setMessage(action === 'submit' ? 'Milestone submitted for review.' : action === 'approve' ? 'Milestone approved and completed.' : 'Milestone returned for correction.')
      if (action === 'decline') { setDecliningMilestone(undefined); setDeclineComment('') }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to update milestone') }
    finally { setUpdatingMilestone('') }
  }
  return <>
    <PageMetaData title={project?.name || 'Project Details'} /><PageBreadcrumb subName="Project Management" title="Project Details" />
    <Link to={['admin', 'superadmin'].includes(user?.role || '') ? '/projects/monitor' : '/projects'} className="btn btn-outline-secondary btn-sm mb-3">Back to projects</Link>
    {error && <Alert variant="danger" role="alert">{error}</Alert>}
    {message && <Alert variant="success" role="status">{message}</Alert>}
    {loading ? <p role="status">Loading project…</p> : !project ? null : <>
      {project && <Card className="border-0 shadow-sm"><CardBody className="p-3 p-lg-4"><div className="d-flex justify-content-between align-items-center gap-3 mb-3"><h4 className="card-title mb-0">Project Summary</h4>{!['admin', 'superadmin'].includes(user?.role || '') && project.owner?._id === user?._id && !editing && <Button size="sm" variant="outline-primary" onClick={() => { setEditing(true); setMessage('') }}>Edit project</Button>}</div><Row className="g-3"><Col md={6}><span className="text-muted">Project</span><div className="fw-semibold">{project.name} ({project.code})</div></Col><Col md={3}><span className="text-muted">Departments</span><div>{project.departments?.length ? project.departments.map((department) => department.name).join(', ') : project.department?.name || '—'}</div></Col><Col md={3}><span className="text-muted">Project owner</span><div>{project.owner?.name || '—'}</div></Col><Col xs={12}><span className="text-muted">Description</span><div style={{ whiteSpace: 'pre-wrap' }}>{project.description || 'No description provided.'}</div></Col></Row>{editing && <EditProject project={project} token={token} onCancel={() => setEditing(false)} onSaved={(updated) => { setProject(updated); setEditing(false); setMessage('Project updated.') }} />}</CardBody></Card>}
      {summary && <Row className="g-3 mb-3">
        <Col xl={7}><Card className="border-0 shadow-sm h-100"><CardBody className="p-3 p-lg-4"><h4 className="card-title mb-3">Task Summary<InfoTooltip label="task summary" text="Overdue tasks are open and past their deadline. On-time and late counts include completed tasks with a deadline and completion time." /></h4><Row className="g-3">{[{ label: 'Total tasks', value: summary.total }, { label: 'Completed', value: summary.completed }, { label: 'Open', value: summary.open }, { label: 'Overdue', value: summary.overdue }, { label: 'Completed on time', value: summary.completedOnTime }, { label: 'Completed late', value: summary.completedLate }].map((item) => <Col sm={4} xs={6} key={item.label}><div className="text-muted">{item.label}</div><div className="fs-20 fw-semibold">{item.value}</div></Col>)}</Row></CardBody></Card></Col>
        <Col xl={5}><Card className="border-0 shadow-sm h-100"><CardBody className="p-3 p-lg-4"><h4 className="card-title mb-1">Project Progress<InfoTooltip label="project progress" text="Milestones have equal weight. Progress is based on tasks you can view." /></h4>{summary.milestoneCount ? <><ReactApexChart type="donut" height={250} series={[summary.projectProgress, 100 - summary.projectProgress]} options={{ labels: ['Completed', 'Remaining'], colors: ['#22c55e', '#e5e7eb'], legend: { position: 'bottom' }, chart: { toolbar: { show: false } } }} /><p className="text-center fw-semibold mb-2">{Math.round(summary.projectProgress)}% complete</p></> : <p className="text-muted mt-3 mb-0">Add a milestone to track project progress.</p>}</CardBody></Card></Col>
      </Row>}
      <Card className="border-0 shadow-sm"><CardBody className="p-3 p-lg-4"><div className="d-flex justify-content-between align-items-center gap-2 mb-3"><h4 className="card-title mb-0">Project People</h4>{isCollaborator && !['admin', 'superadmin'].includes(user?.role || '') && <AddProjectTeam project={project} token={token} onSaved={(updated) => { setProject(updated); setMessage('Project people added.') }} />}</div><p className="mb-2"><span className="text-muted">Owner: </span>{project.owner?.name || '—'}</p><p className="mb-2"><span className="text-muted">Collaborators: </span>{project.members?.map((member) => member.name).join(', ') || 'None'}</p><p className="mb-2"><span className="text-muted">Viewers: </span>{project.viewers?.map((viewer) => viewer.name).join(', ') || 'None'}</p><p className="mb-0"><span className="text-muted">Visible task assignees: </span>{summary?.assignees.map((person) => person.name).join(', ') || 'None'}</p></CardBody></Card>
      <Card className="border-0 shadow-sm"><CardBody className="p-3 p-lg-4"><h4 className="card-title mb-3">Project Attachments</h4>{project.attachments?.length ? <div className="attachment-list">{project.attachments.map((file) => <div className="attachment-row" key={file.key}><span className="attachment-icon"><IconifyIcon icon="bx:paperclip" /></span><span className="attachment-meta"><span className="attachment-name">{file.originalName || 'Attachment'}</span></span>{file.url ? <a className="btn btn-sm btn-outline-primary text-nowrap" href={file.url} target="_blank" rel="noreferrer"><IconifyIcon icon="bx:download" className="me-1" />Download</a> : <Button size="sm" variant="outline-secondary" disabled>Unavailable</Button>}</div>)}</div> : <p className="text-muted mb-0">No project attachments.</p>}</CardBody></Card>
      <ProjectMeetings projectId={projectId} token={token} userId={user?._id} ownerId={project?.owner?._id} canWrite={Boolean(canSubmitMilestone)} initialMeetingId={new URLSearchParams(location.search).get('meeting') || undefined} />
      <Card className="border-0 shadow-sm"><CardBody className="p-3 p-lg-4"><div className="d-flex justify-content-between align-items-center gap-2 mb-3"><h4 className="card-title mb-0">Milestones</h4>{canSubmitMilestone && <Link className="btn btn-sm btn-outline-primary" to={`/projects/milestones/create?project=${encodeURIComponent(projectId)}`}>Add milestone</Link>}</div>
        {projectMilestones.length ? <Table responsive hover className="align-middle mb-0"><thead className="table-light"><tr><th>Milestone</th><th>Deadline</th><th>Status</th><th>Progress</th><th>Action</th></tr></thead><tbody>{projectMilestones.map((milestone) => { const progress = summary?.milestoneProgress.find((item) => item.milestone === milestone._id); const isSubmitter = milestone.submittedBy === user?._id; return <tr key={milestone._id}><td>{milestone.status === 'completed' && <IconifyIcon icon="bx:check-circle" className="text-success me-1" aria-label="Approved" />}{milestone.name}{!!milestone.reviewRejections?.length && <details className="mt-1"><summary>Correction notes ({milestone.reviewRejections.length})</summary>{milestone.reviewRejections.map((rejection) => <p key={rejection._id} className="small mb-1" style={{ whiteSpace: 'pre-wrap' }}>{rejection.comment}</p>)}</details>}</td><td>{milestone.dueDate?.slice(0, 10) || 'Not set'}</td><td className="text-capitalize">{milestone.status === 'review' ? 'Awaiting review' : milestone.status}</td><td>{Math.round(progress?.percent || 0)}% <span className="text-muted">({progress?.completed || 0}/{progress?.total || 0} visible tasks)</span></td><td>{milestone.status === 'review' && canSubmitMilestone && !isSubmitter ? <div className="d-flex gap-2"><Button size="sm" variant="outline-success" disabled={!!updatingMilestone} onClick={() => changeMilestone(milestone, 'approve')}>Approve</Button><Button size="sm" variant="outline-danger" disabled={!!updatingMilestone} onClick={() => { setDecliningMilestone(milestone); setDeclineComment('') }}>Decline</Button></div> : ['planned', 'active'].includes(milestone.status) && canSubmitMilestone ? <Button size="sm" variant="outline-primary" disabled={!!updatingMilestone} onClick={() => changeMilestone(milestone, 'submit')}>Submit for review</Button> : '—'}</td></tr> })}</tbody></Table> : <p className="text-muted mb-0">No milestones for this project.</p>}
      </CardBody></Card>
      <Card className="border-0 shadow-sm"><CardBody className="p-3 p-lg-4"><div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3"><h4 className="card-title mb-0">Project Tasks<InfoTooltip label="project tasks" text="Only tasks you have permission to view are shown." /></h4>{canSubmitMilestone && <Link className="btn btn-sm btn-outline-primary" to={`/tasks/create?project=${encodeURIComponent(projectId)}`}>Create task</Link>}</div>
        {loadingTasks ? <p role="status">Loading tasks…</p> : !error && (tasks.length ? <><Table responsive hover className="align-middle mb-0"><thead className="table-light"><tr><th>Task</th><th>Milestone</th><th>Task Owner</th><th>Current Assignee</th><th>Status</th><th>Deadline</th></tr></thead><tbody>{tasks.map((task) => <tr key={task._id}><td><Link to={`/tasks/${task._id}`}>{task.ticketNumber ? `${task.ticketNumber} · ` : ''}{task.title}</Link></td><td>{task.milestone?.name || '—'}</td><td>{task.createdBy?.name || '—'}</td><td>{task.assignee?.name || '—'}</td><td>{taskStatusLabel(task.status)}</td><td>{task.dueDate ? new Date(task.dueDate).toLocaleString() : '—'}</td></tr>)}</tbody></Table><div className="d-flex gap-2 align-items-center mt-4"><Button variant="outline-primary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button><span>Page {page} · {total} visible tasks</span><Button variant="outline-primary" disabled={page * 100 >= total} onClick={() => setPage(page + 1)}>Next</Button></div></> : <p className="text-muted mb-0">No visible tasks for this project.</p>)}
      </CardBody></Card>
    </>}
    <Modal show={Boolean(decliningMilestone)} onHide={() => setDecliningMilestone(undefined)} centered><Form onSubmit={(event) => { event.preventDefault(); if (decliningMilestone) void changeMilestone(decliningMilestone, 'decline', declineComment) }}><Modal.Header closeButton><Modal.Title>Return milestone for correction</Modal.Title></Modal.Header><Modal.Body><Form.Group controlId="milestone-decline-comment"><Form.Label>Correction note</Form.Label><Form.Control as="textarea" rows={4} value={declineComment} onChange={(event) => setDeclineComment(event.target.value)} maxLength={2000} required autoFocus /><Form.Text>Explain what must be corrected before it is submitted again.</Form.Text></Form.Group></Modal.Body><Modal.Footer><Button variant="light" type="button" onClick={() => setDecliningMilestone(undefined)} disabled={Boolean(updatingMilestone)}>Cancel</Button><Button variant="danger" type="submit" disabled={!declineComment.trim() || Boolean(updatingMilestone)}>{updatingMilestone ? 'Returning…' : 'Return for correction'}</Button></Modal.Footer></Form></Modal>
  </>
}
