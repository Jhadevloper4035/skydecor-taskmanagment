import { currentYear } from '@/context/constants'
import { Col, Container, Row } from 'react-bootstrap'

const Footer = () => {
  return (
    <footer className="footer">
      <Container fluid>
        <Row>
          <Col xs={12} className="text-center">
            <span>
              {currentYear} © Skydecor Task Management System. Made by{' '}<strong>Brandkey</strong>.
            </span>
          </Col>
        </Row>
      </Container>
    </footer>
  )
}

export default Footer
