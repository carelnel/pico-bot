import { updateEveryRobot } from '../../utils/updates'

// "Update all": every robot that is behind fetches the newest version over Wi-Fi. One that is
// switched off does it when it is back, and one that needs a cable is named, so nobody waits for it.
export default defineEventHandler(() => updateEveryRobot())
