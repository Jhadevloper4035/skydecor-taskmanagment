import PageMetaData from '@/components/PageTitle'
import Spinner from '@/components/Spinner'
import { useAuthContext } from '@/context/useAuthContext'
import { useUserManagementStore } from '@/store/userManagementStore'
import type { UserType } from '@/types/auth'
import defaultAvatar from '@/assets/images/users/dummy-avatar.jpg'
import { Background, BackgroundVariant, Controls, Handle, MiniMap, Position, ReactFlow, type Edge, type Node, type NodeProps, type NodeTypes } from '@xyflow/react'
import { useEffect, useMemo } from 'react'
import { Alert, Badge, Button, Card, CardBody } from 'react-bootstrap'

type PersonNodeData = {
  email: string
  name: string
  role: string
  designation?: string
  territories?: string[]
}

type PersonNode = Node<PersonNodeData, 'person'>

const roleLabel = (role: string) => role === 'team-lead' ? 'Team Lead' : role === 'superadmin' ? 'Administrator' : role === 'admin' ? 'Admin' : role || 'Team Member'
const reportingParents = (person: UserType): string[] => (person.reportingTo?.length
  ? person.reportingTo
  : [person.manager, ...(person.additionalDirectors || [])]).filter((id): id is string => Boolean(id))

const PersonFlowNode = ({ data }: NodeProps<PersonNode>) => (
  <>
    <Handle type="target" position={Position.Top} isConnectable={false} />
    <article className={`hierarchy-flow-node hierarchy-flow-node-${data.role}`}>
      <img className="hierarchy-flow-avatar" src={defaultAvatar} alt="" />
      <div>
        <span className="hierarchy-flow-role">{data.designation || roleLabel(data.role)}</span>
        <h6>{data.name}</h6>
        <p>{data.territories?.length ? data.territories.join(' · ') : data.email}</p>
      </div>
    </article>
    <Handle type="source" position={Position.Bottom} isConnectable={false} />
  </>
)

const nodeTypes: NodeTypes = { person: PersonFlowNode }

const collectBranchUsers = (rootId: string, users: UserType[]) => {
  const visibleIds = new Set([rootId])
  let parents = [rootId]

  while (parents.length) {
    const children = users.filter((person) => reportingParents(person).some((parentId) => parents.includes(parentId)) && !visibleIds.has(person._id))
    children.forEach((person) => visibleIds.add(person._id))
    parents = children.map((person) => person._id)
  }

  return users.filter((person) => visibleIds.has(person._id))
}

const createFlow = (hierarchyUsers: UserType[]) => {
  const visibleIds = new Set(hierarchyUsers.map((person) => person._id))
  const edges: Edge[] = hierarchyUsers.flatMap((person) => reportingParents(person)
    .filter((parentId) => visibleIds.has(parentId))
    .map((parentId) => ({ id: `${parentId}-${person._id}`, source: parentId, target: person._id, type: 'smoothstep', style: { stroke: 'var(--bs-primary)', strokeWidth: 2 } })))

  const peopleById = new Map(hierarchyUsers.map((person) => [person._id, person]))
  const treeChildren = new Map<string, string[]>()
  hierarchyUsers.forEach((person) => {
    const primaryParent = reportingParents(person).find((parentId) => visibleIds.has(parentId))
    if (primaryParent) treeChildren.set(primaryParent, [...(treeChildren.get(primaryParent) || []), person._id])
  })
  treeChildren.forEach((childIds) => childIds.sort((left, right) => (peopleById.get(left)?.name || '').localeCompare(peopleById.get(right)?.name || '')))

  const childIds = new Set([...treeChildren.values()].flat())
  const roots = hierarchyUsers.filter((person) => !childIds.has(person._id)).sort((left, right) => left.name.localeCompare(right.name))
  const widthCache = new Map<string, number>()
  const branchWidth = (personId: string): number => {
    if (widthCache.has(personId)) return widthCache.get(personId) || 1
    const children = treeChildren.get(personId) || []
    const width = children.length ? children.reduce((total, childId) => total + branchWidth(childId), 0) : 1
    widthCache.set(personId, width)
    return width
  }

  const positions = new Map<string, { x: number; y: number }>()
  const placeBranch = (personId: string, level: number, startColumn: number): number => {
    const children = treeChildren.get(personId) || []
    if (!children.length) {
      positions.set(personId, { x: startColumn * 220, y: level * 155 })
      return startColumn
    }

    let childColumn = startColumn
    const childCenters = children.map((childId) => {
      const center = placeBranch(childId, level + 1, childColumn)
      childColumn += branchWidth(childId)
      return center
    })
    const center = childCenters.reduce((total, value) => total + value, 0) / childCenters.length
    positions.set(personId, { x: center * 220, y: level * 155 })
    return center
  }

  let nextColumn = 0
  roots.forEach((root) => {
    placeBranch(root._id, 0, nextColumn)
    nextColumn += branchWidth(root._id) + 1
  })
  hierarchyUsers.filter((person) => !positions.has(person._id)).forEach((person) => {
    placeBranch(person._id, 0, nextColumn)
    nextColumn += branchWidth(person._id) + 1
  })

  const nodes: PersonNode[] = hierarchyUsers.map((person) => ({
    id: person._id,
    type: 'person',
    position: positions.get(person._id) || { x: 0, y: 0 },
    data: { name: person.name, email: person.email, designation: person.designation, role: person.role, territories: person.territories },
  }))

  return { edges, nodes }
}

const TeamHierarchyPage = () => {
  const { user } = useAuthContext()
  const users = useUserManagementStore((state) => state.users)
  const loading = useUserManagementStore((state) => state.loading)
  const error = useUserManagementStore((state) => state.error)
  const fetchHierarchyUsers = useUserManagementStore((state) => state.fetchHierarchyUsers)
  const clearUsers = useUserManagementStore((state) => state.clearUsers)
  const isAdmin = ['superadmin', 'admin'].includes(user?.role || '')
  const canViewHierarchy = ['superadmin', 'admin', 'director', 'manager', 'team-lead'].includes(user?.role || '')

  useEffect(() => {
    if (canViewHierarchy) fetchHierarchyUsers().catch(() => undefined)
    else clearUsers()
  }, [canViewHierarchy, clearUsers, fetchHierarchyUsers])

  const hierarchyUsers = useMemo(() => {
    if (isAdmin) return users
    const root = users.find((person) => person._id === user?._id) || user
    return root?._id ? collectBranchUsers(root._id, users) : []
  }, [isAdmin, user, users])
  const flow = useMemo(() => createFlow(hierarchyUsers), [hierarchyUsers])

  if (!canViewHierarchy) return <Alert variant="warning">Only team leads, managers, directors, and administrators can view the team hierarchy.</Alert>

  return (
    <div className="team-hierarchy-page">
      <PageMetaData title={isAdmin ? 'All Team Hierarchy' : 'Team Hierarchy'} />
      <Card className="border-0 shadow-sm mb-4">
        <CardBody className="p-3 p-lg-4">
          <div className="d-flex flex-column flex-lg-row align-items-lg-center justify-content-between gap-3">
            <div>
              <h4 className="mb-1">{isAdmin ? 'All team hierarchy' : 'Team hierarchy'}</h4>
              <p className="text-muted mb-0">Pan, zoom, and inspect the complete reporting structure from one board.</p>
            </div>
            <div className="d-flex align-items-end gap-2">
              <Badge bg="light" text="dark">{hierarchyUsers.length} people</Badge>
              <Button variant="outline-primary" type="button" onClick={() => fetchHierarchyUsers().catch(() => undefined)} disabled={loading}>
                Refresh
              </Button>
            </div>
          </div>
        </CardBody>
      </Card>

      {error && <Alert variant="danger">{error}</Alert>}
      {loading && !users.length && <Card><CardBody className="text-center py-5"><Spinner className="spinner-border-sm me-2" tag="span" />Loading team hierarchy...</CardBody></Card>}
      {!loading && !hierarchyUsers.length && <Alert variant="info">No team hierarchy is available yet.</Alert>}

      {!!hierarchyUsers.length && <Card className="border-0 shadow-sm">
        <CardBody className="p-0"><div className="hierarchy-flow-canvas hierarchy-pin-board">
          <ReactFlow
            nodes={flow.nodes}
            edges={flow.edges}
            nodeTypes={nodeTypes}
            fitView
            fitViewOptions={{ padding: 0.16 }}
            minZoom={0.1}
            maxZoom={1.5}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable
            panOnDrag
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
            <Controls showInteractive={false} />
            <MiniMap pannable zoomable nodeColor={(node) => node.data.role === 'director' ? '#8b5cf6' : node.data.role === 'manager' ? '#0d6efd' : '#20c997'} />
          </ReactFlow>
        </div></CardBody>
      </Card>}
    </div>
  )
}

export default TeamHierarchyPage
