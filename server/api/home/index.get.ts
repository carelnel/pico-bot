import { homeOverview } from '../../utils/home'

// What is connected and what is in the house, for the Smart home page. Never the token.
export default defineEventHandler(() => homeOverview())
