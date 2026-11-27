import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Alert, Button, Card, CardBody, Col, Form, Row } from 'react-bootstrap'
import ReactSelect from 'react-select'

import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import PageMetaData from '@/components/PageTitle'
import IconifyIcon from '@/components/wrappers/IconifyIcon'
import InfoTooltip from '@/components/InfoTooltip'
import DropzoneFormInput from '@/components/form/DropzoneFormInput'
import { apiFetch } from '@/helpers/api'
import { uploadMultipartFiles } from '@/helpers/upload'
import { useAuthStore } from '@/store/authStore'
import type { UploadFileType } from '@/types/component-props'

type Person = { _id: string; name: string; role: string }
type Department = { _id: string; name: string }
type Project = { _id: string; name: string; code: string }
type PersonOption = { value: string; label: string }
type Attachment = { key: string; originalName?: string; checksum?: string; attachmentToken?: string }

const CreateProject = () => {
  const token = useAuthStore((state) => state.token)
  const user = useAuthStore((state) => state.user)
  const [people, setPeople] = useState<Person[]>([])
  const [departments, setDepartments] = useState<Department[]>([])
  const [selectedDepartments, setSelectedDepartments] = useState<PersonOption[]>([])
  const [members, setMembers] = useState<PersonOption[]>([])
  const [viewers, setViewers] = useState<PersonOption[]>([])
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [uploadFailed, setUploadFailed] = useState(false)
  const uploadingRef = useRef(false)
  const createRequestRef = useRef<{ body: string; key: string } | undefined>(undefined)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    const [personResponse, departmentResponse] = await Promise.all([
      apiFetch<{ data: Person[] }>('/projects/people', { token }),
      apiFetch<{ data: Department[] }>('/projects/departments', { token }),
    ])
    setPeople(personResponse.data)
    setDepartments(departmentResponse.data)
  }, [token])

  useEffect(() => {
    load()
      .catch((cause) => setError(cause instanceof Error ? cause.message : 'Unable to load projects'))
      .finally(() => setLoading(false))
  }, [load])

  const uploadFiles = async (files: UploadFileType[]) => {
    if (!token || !files.length) return
    if (uploadingRef.current) { setError('Wait for the current upload to finish.'); return }
    if (attachments.length + files.length > 10) { setError('A project can have up to 10 attachments.'); return }
    uploadingRef.current = true
    setUploading(true); setUploadFailed(false); setUploadProgress(0); setError('')
    try {
      const uploaded = await uploadMultipartFiles<Attachment>(files, token, setUploadProgress)
      setAttachments((current) => [...current, ...uploaded])
    } catch (cause) {
      setUploadFailed(true)
      setError(cause instanceof Error ? cause.message : 'Unable to upload attachments')
    } finally { uploadingRef.current = false; setUploading(false) }
  }

  const createProject = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (uploadingRef.current || uploadFailed) { setError(uploadFailed ? 'Please upload the failed files again before saving.' : 'Wait for attachments to finish uploading.'); return }
    if (!selectedDepartments.length) { setError('Select at least one department.'); return }
    const form = event.currentTarget
    const data = new FormData(form)
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const body = JSON.stringify({
        name: data.get('name'),
        description: data.get('description'),
        departments: selectedDepartments.map((department) => department.value),
        members: members.map((member) => member.value),
        viewers: viewers.map((viewer) => viewer.value),
        attachments,
      })
      if (createRequestRef.current?.body !== body) {
        const bytes = crypto.getRandomValues(new Uint8Array(16))
        createRequestRef.current = { body, key: Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('') }
      }
      const result = await apiFetch<{ data: Project }>('/projects', {
        method: 'POST',
        token,
        headers: { 'Idempotency-Key': createRequestRef.current.key },
        body,
      })
      createRequestRef.current = undefined
      form.reset()
      setMembers([])
      setSelectedDepartments([])
      setViewers([])
      setAttachments([])
      setMessage(`Project created. Project code: ${result.data.code}`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to create project')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <PageMetaData title="Create Project" />
      <Row className="justify-content-center">
        <Col xl={11} xxl={10}>
      <PageBreadcrumb subName="Project Management" title="Create Project" />
      {error && (
        <Alert variant="danger" role="alert">
          {error}
        </Alert>
      )}
      {message && (
        <Alert variant="success" role="status">
          {message}
        </Alert>
      )}
      {loading ? (
        <p role="status">Loading project details…</p>
      ) : (
            <Card className="border-0 shadow-sm">
              <CardBody className="p-3 p-lg-4">
                <div className="d-flex align-items-start justify-content-between gap-3 border-bottom pb-3 mb-4">
                  <div><h4 className="card-title mb-1">Create Project</h4></div>
                  <span className="avatar-md rounded-circle bg-primary bg-opacity-10 text-primary d-inline-flex align-items-center justify-content-center flex-shrink-0"><IconifyIcon icon="bx:folder-plus" className="fs-20" /></span>
                </div>
                {!departments.length && (
                  <Alert variant="info">No departments are available. Ask an administrator to create a department first.</Alert>
                )}
                <Form onSubmit={createProject}>
                  <Row className="g-3">
                    <Col lg={6}>
                      <Form.Group controlId="project-name">
                        <Form.Label>Project name</Form.Label>
                        <Form.Control name="name" placeholder="New Catalogue Launch" maxLength={120} required />
                      </Form.Group>
                    </Col>
                    <Col lg={6}>
                      <Form.Group controlId="project-department">
                        <Form.Label>Departments</Form.Label><InfoTooltip label="project departments" text="The first selected department is the primary department for project tasks." />
                        <ReactSelect<PersonOption, true> inputId="project-department" isMulti required value={selectedDepartments} options={departments.map((item) => ({ value: item._id, label: item.name }))} onChange={(selected) => setSelectedDepartments([...selected])} classNamePrefix="react-select" placeholder="Select departments" />
                      </Form.Group>
                    </Col>
                    <Col xs={12}>
                      <Form.Group controlId="project-description">
                        <Form.Label>Description (optional)</Form.Label>
                        <Form.Control as="textarea" rows={4} name="description" maxLength={2000} placeholder="Describe the project and its goals" />
                      </Form.Group>
                    </Col>
                    <Col xs={12}>
                      <Form.Group controlId="project-members">
                        <Form.Label>Project collaborators</Form.Label><InfoTooltip label="project collaborators" text="Collaborators can create project tasks within their assignment permissions." />
                        <ReactSelect<PersonOption, true>
                          inputId="project-members"
                          classNamePrefix="react-select"
                          isMulti
                          options={people.filter((person) => person._id !== user?._id && !viewers.some((viewer) => viewer.value === person._id)).map((person) => ({ value: person._id, label: `${person.name} (${person.role})` }))}
                          value={members}
                          onChange={(selected) => setMembers([...selected])}
                          placeholder="Select collaborators"
                        />
                      </Form.Group>
                    </Col>
                    <Col xs={12}>
                      <Form.Group controlId="project-viewers">
                        <Form.Label>Project viewers</Form.Label><InfoTooltip label="project viewers" text="Viewers can see project updates and tasks they have permission to view." />
                        <ReactSelect<PersonOption, true>
                          inputId="project-viewers"
                          classNamePrefix="react-select"
                          isMulti
                          options={people.filter((person) => person._id !== user?._id && !members.some((member) => member.value === person._id)).map((person) => ({ value: person._id, label: `${person.name} (${person.role})` }))}
                          value={viewers}
                          onChange={(selected) => setViewers([...selected])}
                          placeholder="Select viewers"
                        />
                      </Form.Group>
                    </Col>
                    <Col xs={12}>
                      <div className="mb-1"><span className="fs-14">Project attachments (optional)</span><InfoTooltip label="project attachments" text="PDF, Office documents, CSV, TXT and images. Up to 5 files per upload, 10 MB each; 10 files per project." /></div>
                      <DropzoneFormInput iconProps={{ icon: 'bx:cloud-upload', height: 34, width: 34 }} text="Drag & drop files here, or browse" showPreview={false} onFileUpload={uploadFiles} />
                      {uploading && <p role="status" className="text-muted mt-2 mb-0">Uploading attachments… {uploadProgress}%</p>}
                      {uploadFailed && <Button type="button" variant="link" className="px-0" onClick={() => { setUploadFailed(false); setError('') }}>Continue without the failed upload</Button>}
                      {attachments.length > 0 && <div className="attachment-list mt-3">{attachments.map((file) => <div className="attachment-row" key={file.key}><span className="attachment-icon"><IconifyIcon icon="bx:paperclip" /></span><span className="attachment-meta"><span className="attachment-name">{file.originalName || 'Attachment'}</span></span><Button variant="link" className="attachment-remove" onClick={() => setAttachments((current) => current.filter((item) => item.key !== file.key))} aria-label={`Remove ${file.originalName || 'attachment'}`}><IconifyIcon icon="bx:x" /></Button></div>)}</div>}
                    </Col>
                  </Row>
                  <Button className="mt-4" type="submit" disabled={saving || uploading || !departments.length}>
                    {saving ? 'Saving…' : 'Create project'}
                  </Button>
                </Form>
              </CardBody>
            </Card>
      )}
        </Col>
      </Row>
    </>
  )
}

export default CreateProject
