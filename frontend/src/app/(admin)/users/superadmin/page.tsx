import { useState, type FormEvent } from 'react'
import { Alert, Button, Card, CardBody, Form } from 'react-bootstrap'
import { apiFetch } from '@/helpers/api'
import PageBreadcrumb from '@/components/layout/PageBreadcrumb'

export default function SuperadminSetup() {
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    setError(''); setMessage(''); setSaving(true)
    try {
      await apiFetch('/users/superadmin', { method: 'POST', body: JSON.stringify({ name: values.get('name'), email: values.get('email'), phone: values.get('phone'), password: values.get('password') }) })
      form.reset()
      setMessage('Superadmin created. They can sign in to monitor service status and notification failures.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to create superadmin') }
    finally { setSaving(false) }
  }
  return <>
    <PageBreadcrumb subName="Users" title="Create Superadmin" />
    <Card><CardBody>
      <h4>Create Superadmin</h4>
      <p>One superadmin can monitor service status and notification failures.</p>
      {error && <Alert variant="danger" role="alert">{error}</Alert>}
      {message && <Alert variant="success" role="status">{message}</Alert>}
      <Form onSubmit={submit}>
        <Form.Group className="mb-3" controlId="superadmin-name"><Form.Label>Name</Form.Label><Form.Control name="name" required maxLength={120} /></Form.Group>
        <Form.Group className="mb-3" controlId="superadmin-email"><Form.Label>Email</Form.Label><Form.Control name="email" type="email" required maxLength={254} /></Form.Group>
        <Form.Group className="mb-3" controlId="superadmin-phone"><Form.Label>Phone</Form.Label><Form.Control name="phone" required maxLength={40} /></Form.Group>
        <Form.Group className="mb-3" controlId="superadmin-password"><Form.Label>Password</Form.Label><Form.Control name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={128} /></Form.Group>
        <Button type="submit" disabled={saving}>{saving ? 'Creating…' : 'Create superadmin'}</Button>
      </Form>
    </CardBody></Card>
  </>
}
