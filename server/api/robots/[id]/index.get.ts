import { getRobot } from '../../../utils/robots'

export default defineEventHandler((event) => getRobot(getRouterParam(event, 'id')!))
