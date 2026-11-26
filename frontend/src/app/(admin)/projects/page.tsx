import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Alert, Button, Card, CardBody, Col, Form, Row, Table } from 'react-bootstrap'
import { Link, useParams } from 'react-router-dom'
import ReactApexChart from 'react-apexcharts'
import ReactSelect from 'react-select'
import IconifyIcon from '@/components/wrappers/IconifyIcon'
import DropzoneFormInput from '@/components/form/DropzoneFormInput'
import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import PageMetaData from '@/components/PageTitle'
import { apiFetch } from '@/helpers/api'
import { uploadMultipartFiles } from '@/helpers/upload'
import { useAuthStore } from '@/store/authStore'
import type { UserType } from '@/types/auth'
import type { UploadFileType } from '@/types/component-props'

type Attachment = { key: string; originalName?: string; url?: string; checksum?: string; attachmentToken?: string }
type Project = { _id: string; name: string; code: string; description?: string; department?: { name: string }; owner?: UserType; members?: UserType[]; viewers?: UserType[]; attachments?: Attachment[] }
type Milestone = { _id: string; name: string; project?: { _id: string }; dueDate?: string; status: string }
type Task = { _id: string; ticketNumber?: string; title: string; status: string; dueDate?: string; assignee?: { name: string }; milestone?: { _id: string; name?: string } }
type Summary = { total: number; completed: number; open: number; overdue: number; completedOnTime: number; completedLate: number; assignees: { _id: string; name: string; role: string }[]; milestoneCount: number; milestoneProgress: { milestone: string; total: number; completed: number; percent: number }[]; projectProgress: number }
type PersonOption = { value: string; label: string }

function EditProject({ project, token, onSaved, onCancel }: { project: Project; token?: string; onSaved: (project: Project) => void; onCancel: () => void }) {
  const [people, setPeople] = useState<PersonOption[]>([])
  const [members, setMembers] = useState<PersonOption[]>((project.members || []).map((person) => ({ value: person._id, label: person.name })))
  const [viewers, setViewers] = useState<PersonOption[]>((project.viewers || []).map((person) => ({ value: person._id, label: person.name })))
  const [attachments, setAttachments] = useState<Attachment[]>(project.attachments || [])
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [uploadFailed, setUploadFailed] = useState(false)
  const uploadingRef = useRef(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    apiFetch<{ data: { _id: string; name: string; role: string }[] }>('/projects/people', { token })
      .then((result) => setPeople(result.data.filter((person) => person._id !== project.owner?._id).map((person) => ({ value: person._id, label: `${person.name} (${person.role})` }))))
      .catch((cause) => setError(cause instanceof Error ? cause.message : 'Unable to load project people'))
      .finally(() => setLoading(false))
  }, [token, project.owner?._id])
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
    const memberIds = members.map((person) => person.value)
    const viewerIds = viewers.map((person) => person.value)
    const sameIds = (a: string[], b: string[]) => [...a].sort().join(',') === [...b].sort().join(',')
    const changedPeople = !sameIds(memberIds, (project.members || []).map((person) => person._id)) || !sameIds(viewerIds, (project.viewers || []).map((person) => person._id))
    const changedAttachments = !sameIds(attachments.map((file) => file.key), (project.attachments || []).map((file) => file.key))
    setSaving(true); setError('')
    try {
      const result = await apiFetch<{ data: Project }>(`/projects/${project._id}`, { method: 'PATCH', token, body: JSON.stringify({ name: data.get('name'), description: data.get('description'), ...(changedPeople ? { members: memberIds, viewers: viewerIds } : {}), ...(changedAttachments ? { attachments } : {}) }) })
      onSaved(result.data)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to update project') }
    finally { setSaving(false) }
  }
  const options = [...new Map([...people, ...members, ...viewers].map((person) => [person.value, person])).values()]
  return <Form onSubmit={save} className="mt-4 border-top pt-4">
    {error && <Alert variant="danger" role="alert">{error}</Alert>}
    <Row className="g-3">
      <Form.Group as={Col} md={6} controlId="edit-project-name"><Form.Label>Project name</Form.Label><Form.Control name="name" defaultValue={project.name} maxLength={120} required /></Form.Group>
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
  return <>
    <PageMetaData title={project?.name || 'Project Details'} /><PageBreadcrumb subName="Project Management" title="Project Details" />
    <Link to="/projects" className="btn btn-outline-secondary btn-sm mb-3">Back to projects</Link>
    {error && <Alert variant="danger" role="alert">{error}</Alert>}
    {message && <Alert variant="success" role="status">{message}</Alert>}
    {loading ? <p role="status">Loading project…</p> : !project ? null : <>
      {project && <Card className="border-0 shadow-sm"><CardBody className="p-3 p-lg-4"><div className="d-flex justify-content-between align-items-center gap-3 mb-3"><h4 className="card-title mb-0">Project Summary</h4>{project.owner?._id === user?._id && !editing && <Button size="sm" variant="outline-primary" onClick={() => { setEditing(true); setMessage('') }}>Edit project</Button>}</div><Row className="g-3"><Col md={6}><span className="text-muted">Project</span><div className="fw-semibold">{project.name} ({project.code})</div></Col><Col md={3}><span className="text-muted">Department</span><div>{project.department?.name || '—'}</div></Col><Col md={3}><span className="text-muted">Project owner</span><div>{project.owner?.name || '—'}</div></Col><Col xs={12}><span className="text-muted">Description</span><div style={{ whiteSpace: 'pre-wrap' }}>{project.description || 'No description provided.'}</div></Col></Row>{editing && <EditProject project={project} token={token} onCancel={() => setEditing(false)} onSaved={(updated) => { setProject(updated); setEditing(false); setMessage('Project updated.') }} />}</CardBody></Card>}
      {summary && <Row className="g-3 mb-3">
        <Col xl={7}><Card className="border-0 shadow-sm h-100"><CardBody className="p-3 p-lg-4"><h4 className="card-title mb-3">Task Summary</h4><Row className="g-3">{[{ label: 'Total tasks', value: summary.total }, { label: 'Completed', value: summary.completed }, { label: 'Open', value: summary.open }, { label: 'Overdue', value: summary.overdue }, { label: 'Completed on time', value: summary.completedOnTime }, { label: 'Completed late', value: summary.completedLate }].map((item) => <Col sm={4} xs={6} key={item.label}><div className="text-muted">{item.label}</div><div className="fs-20 fw-semibold">{item.value}</div></Col>)}</Row><p className="text-muted mt-3 mb-0">Overdue tasks are open and past their deadline. On-time and late counts include completed tasks with a deadline and completion time.</p></CardBody></Card></Col>
        <Col xl={5}><Card className="border-0 shadow-sm h-100"><CardBody className="p-3 p-lg-4"><h4 className="card-title mb-1">Project Progress</h4>{summary.milestoneCount ? <><ReactApexChart type="donut" height={250} series={[summary.projectProgress, 100 - summary.projectProgress]} options={{ labels: ['Completed', 'Remaining'], colors: ['#22c55e', '#e5e7eb'], legend: { position: 'bottom' }, chart: { toolbar: { show: false } } }} /><p className="text-center fw-semibold mb-2">{Math.round(summary.projectProgress)}% complete</p><p className="text-muted text-center mb-0">Milestones have equal weight. Based on tasks you can view.</p></> : <p className="text-muted mt-3 mb-0">Add a milestone to track project progress.</p>}</CardBody></Card></Col>
      </Row>}
      <Card className="border-0 shadow-sm"><CardBody className="p-3 p-lg-4"><h4 className="card-title mb-3">Project People</h4><p className="mb-2"><span className="text-muted">Owner: </span>{project.owner?.name || '—'}</p><p className="mb-2"><span className="text-muted">Collaborators: </span>{project.members?.map((member) => member.name).join(', ') || 'None'}</p><p className="mb-2"><span className="text-muted">Viewers: </span>{project.viewers?.map((viewer) => viewer.name).join(', ') || 'None'}</p><p className="mb-0"><span className="text-muted">Visible task assignees: </span>{summary?.assignees.map((person) => person.name).join(', ') || 'None'}</p></CardBody></Card>
      <Card className="border-0 shadow-sm"><CardBody className="p-3 p-lg-4"><h4 className="card-title mb-3">Project Attachments</h4>{project.attachments?.length ? <div className="attachment-list">{project.attachments.map((file) => <div className="attachment-row" key={file.key}><span className="attachment-icon"><IconifyIcon icon="bx:paperclip" /></span><span className="attachment-meta"><span className="attachment-name">{file.originalName || 'Attachment'}</span></span>{file.url ? <a className="btn btn-sm btn-outline-primary text-nowrap" href={file.url} target="_blank" rel="noreferrer"><IconifyIcon icon="bx:download" className="me-1" />Download</a> : <Button size="sm" variant="outline-secondary" disabled>Unavailable</Button>}</div>)}</div> : <p className="text-muted mb-0">No project attachments.</p>}</CardBody></Card>
      <Card className="border-0 shadow-sm"><CardBody className="p-3 p-lg-4"><h4 className="card-title mb-3">Milestones</h4>
        {projectMilestones.length ? <Table responsive hover className="align-middle mb-0"><thead className="table-light"><tr><th>Milestone</th><th>Deadline</th><th>Status</th><th>Progress</th></tr></thead><tbody>{projectMilestones.map((milestone) => { const progress = summary?.milestoneProgress.find((item) => item.milestone === milestone._id); return <tr key={milestone._id}><td>{milestone.name}</td><td>{milestone.dueDate?.slice(0, 10) || 'Not set'}</td><td className="text-capitalize">{milestone.status}</td><td>{Math.round(progress?.percent || 0)}% <span className="text-muted">({progress?.completed || 0}/{progress?.total || 0} visible tasks)</span></td></tr> })}</tbody></Table> : <p className="text-muted mb-0">No milestones for this project.</p>}
      </CardBody></Card>
      <Card className="border-0 shadow-sm"><CardBody className="p-3 p-lg-4"><h4 className="card-title mb-1">Project Tasks</h4><p className="text-muted mb-3">Only tasks you have permission to view are shown.</p>
        {loadingTasks ? <p role="status">Loading tasks…</p> : !error && (tasks.length ? <><Table responsive hover className="align-middle mb-0"><thead className="table-light"><tr><th>Task</th><th>Milestone</th><th>Assignee</th><th>Status</th><th>Deadline</th></tr></thead><tbody>{tasks.map((task) => <tr key={task._id}><td><Link to={`/tasks/${task._id}`}>{task.ticketNumber ? `${task.ticketNumber} · ` : ''}{task.title}</Link></td><td>{task.milestone?.name || '—'}</td><td>{task.assignee?.name || '—'}</td><td>{task.status}</td><td>{task.dueDate ? new Date(task.dueDate).toLocaleString() : '—'}</td></tr>)}</tbody></Table><div className="d-flex gap-2 align-items-center mt-4"><Button variant="outline-primary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button><span>Page {page} · {total} visible tasks</span><Button variant="outline-primary" disabled={page * 100 >= total} onClick={() => setPage(page + 1)}>Next</Button></div></> : <p className="text-muted mb-0">No visible tasks for this project.</p>)}
      </CardBody></Card>
    </>}
  </>
}
