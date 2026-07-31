import { Suspense } from 'react'
import { Col, Container, Row } from 'react-bootstrap'

import Preloader from '@/components/Preloader'
import type { ChildrenType } from '@/types/component-props'

const AuthLayout = ({ children }: ChildrenType) => {
  return (
    <div className="authentication-bg">
      <div className="account-pages">
        <Container className="h-100">
          <Row className="h-100 align-items-center justify-content-center">
            <Col xl={12} className="d-flex align-items-center">
              <Suspense fallback={<Preloader />}>{children}</Suspense>
            </Col>
          </Row>
        </Container>
      </div>
    </div>
  )
}

export default AuthLayout
