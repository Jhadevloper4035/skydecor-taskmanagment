import { Link } from 'react-router-dom'
import { Card, CardBody, Col, Row } from 'react-bootstrap'

import LogoBox from '@/components/LogoBox'
import PageMetaData from '@/components/PageTitle'
import ResetPassForm from './components/ResetPassForm'

import signInImg from '@/assets/images/sign-in.svg'

const ResetPassword = () => {
  return (
    <>
      <PageMetaData title="Reset Password" />

      <Card className="auth-card reset-password-card">
        <CardBody className="p-0">
          <Row className="align-items-center g-0">
            <Col lg={6} className="d-none d-lg-inline-block border-end">
              <div className="auth-page-sidebar">
                <img src={signInImg} width={521} height={521} alt="" className="img-fluid" />
              </div>
            </Col>
            <Col lg={6} className="auth-form-panel">
              <div className="p-4 reset-password-content">
                <LogoBox
                  textLogo={{
                    height: 24,
                    width: 73,
                  }}
                  squareLogo={{ className: 'me-1' }}
                  containerClassName="mx-auto mb-4 text-center auth-logo"
                />
                <h2 className="fw-bold text-center fs-18">Reset Password</h2>
                <p className="text-muted text-center mt-1 mb-4">
                  Verify your email with a one-time code to choose a new password.
                </p>
                <Row className="justify-content-center">
                  <Col xs={12} md={8}>
                    <ResetPassForm />
                    <div className="text-center mt-3">
                      <Link to="/auth/sign-in">Back to sign in</Link>
                    </div>
                  </Col>
                </Row>
              </div>
            </Col>
          </Row>
        </CardBody>
      </Card>
    </>
  )
}

export default ResetPassword
