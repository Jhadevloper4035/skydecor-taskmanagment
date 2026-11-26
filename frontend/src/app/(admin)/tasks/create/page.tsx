import { Col, Row } from 'react-bootstrap'

import PageBreadcrumb from '@/components/layout/PageBreadcrumb'
import PageMetaData from '@/components/PageTitle'
import TaskCreateCard from '@/components/TaskCreateCard'

const CreateTask = () => (
  <>
    <PageMetaData title="Create Task" />
    <Row className="justify-content-center">
      <Col xl={11} xxl={10}>
        <PageBreadcrumb subName="Task Management" title="Create Task" />
        <TaskCreateCard />
      </Col>
    </Row>
  </>
)

export default CreateTask
