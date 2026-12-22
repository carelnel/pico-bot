import { robotFile, robotFiles } from '../../../utils/diagnostics'

// What the robot last sent: its file list, or (with ?name=) one file's text.
export default defineEventHandler((event) => {
  const id = getRouterParam(event, 'id') ?? ''
  const name = String(getQuery(event).name ?? '')
  return name ? { file: robotFile(id, name) } : { list: robotFiles(id) }
})
