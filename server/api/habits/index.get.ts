import { allHabits, habitView } from '../../utils/habits'

export default defineEventHandler(() => allHabits().map(habitView))
