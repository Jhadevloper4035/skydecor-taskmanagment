export const taskStatusLabel = (status: string) => {
  if (status === 'Review') return 'Under Review'
  if (status === 'Done') return 'Completed'
  return status
}
