import { type FormEvent, useState } from 'react'
import { Button, Card, CardBody, Col, Form, Row } from 'react-bootstrap'
import { useNavigate } from 'react-router-dom'
import { toast } from 'react-toastify'

import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import PageMetaData from '@/components/PageTitle'
import { apiFetch } from '@/helpers/api'
import { useAuthStore } from '@/store/authStore'

const ChangePassword = () => {
  const navigate = useNavigate()
  const [currentPassword, setCurrentPassword] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (password !== confirmPassword) {
      setError('New passwords do not match')
      toast.error('New passwords do not match')
      return
    }

    setLoading(true)
    setError('')
    try {
      await apiFetch('/auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword, password }) })
      useAuthStore.getState().clearSession()
      navigate('/auth/sign-in', { replace: true })
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Unable to change password')
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <PageMetaData title="Change Password" />
      <PageBreadcrumb subName="Account" title="Change Password" />
      <Row className="justify-content-center py-4">
        <Col md={8} lg={6} xl={5}>
          <Card>
            <CardBody className="p-4">
              <h4 className="card-title mb-1 text-center">Change Password</h4>
              <p className="text-muted text-center mb-4">Confirm your current password, then choose a new one.</p>
              <Form onSubmit={submit}>
                <Form.Group className="mb-3" controlId="current-password">
                  <Form.Label>Current password</Form.Label>
                  <Form.Control required type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} autoComplete="current-password" />
                </Form.Group>
                <Form.Group className="mb-3" controlId="new-password">
                  <Form.Label>New password</Form.Label>
                  <Form.Control required type="password" minLength={8} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" />
                </Form.Group>
                <Form.Group className="mb-4" controlId="confirm-new-password">
                  <Form.Label>Confirm new password</Form.Label>
                  <Form.Control required type="password" minLength={8} maxLength={128} value={confirmPassword} onChange={(event) => { setConfirmPassword(event.target.value); setError('') }} autoComplete="new-password" isInvalid={Boolean(error)} />
                  <Form.Control.Feedback type="invalid">{error}</Form.Control.Feedback>
                </Form.Group>
                <div className="d-grid">
                  <Button type="submit" disabled={loading}>{loading ? 'Changing…' : 'Change password'}</Button>
                </div>
              </Form>
            </CardBody>
          </Card>
        </Col>
      </Row>
    </>
  )
}

export default ChangePassword
