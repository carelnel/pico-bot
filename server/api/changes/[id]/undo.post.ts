import { undoChange } from '../../../utils/changes'

export default defineEventHandler((event) => undoChange(Number(getRouterParam(event, 'id'))))
