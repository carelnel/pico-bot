import { listPersonalities } from '../../utils/personality'

export default defineEventHandler(async (event) => listPersonalities(getQuery(event).houseRules === '1'))
