import { Card, CardBody, Col, Row } from 'react-bootstrap'

import LogoBox from '@/components/LogoBox'
import PageMetaData from '@/components/PageTitle'
import LoginForm from './LoginForm'

import signInImg from '@/assets/images/sign-in.svg'

const SignIn = () => {
  return (
    <>
      <PageMetaData title="Sign In" />

      <Card className="auth-card">
        <CardBody className="p-0">
          <Row className="align-items-center g-0">
            <Col lg={6} className="d-none d-lg-inline-block border-end">
              <div className="auth-page-sidebar">
                <img src={signInImg} width={521} height={521} alt="" className="img-fluid" />
              </div>
            </Col>
            <Col lg={6} className="auth-form-panel">
              <div className="p-4">
                <LogoBox containerClassName="mx-auto mb-4 text-center auth-logo" />
                <h2 className="fw-bold text-center fs-18">Sign In</h2>
                <p className="text-muted text-center mt-1 mb-4">Enter your email address and password to access admin panel.</p>
                <Row className="justify-content-center">
                  <Col xs={12} md={8}>
                    <LoginForm />
                    {/* <div className="text-center mt-3">
                      <Link to="/auth/setup-admin">Setup first admin</Link>
                    </div> */}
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

export default SignIn
