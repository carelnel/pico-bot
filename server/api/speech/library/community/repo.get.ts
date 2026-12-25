import { HF_REPO, libraryJson, wanted } from '../../../../utils/voiceLibrary'

// One publisher's page: what they wrote about it (as plain text), its voices and its samples.
export default defineEventHandler((event) => libraryJson(`/community/repo?repo=${encodeURIComponent(wanted(getQuery(event).repo, HF_REPO, 'a Hugging Face repository'))}`))
