import { HF_PATH, HF_REPO, HF_REVISION, librarySound, wanted } from '../../../../utils/voiceLibrary'

// A sample a publisher put next to their voice.
export default defineEventHandler((event) => {
  const query = getQuery(event)
  const params = new URLSearchParams({
    repo: wanted(query.repo, HF_REPO, 'a Hugging Face repository'),
    path: wanted(query.path, HF_PATH, 'a file in the repository'),
    revision: wanted(query.revision, HF_REVISION, 'a version of the repository'),
  })
  return librarySound(event, `/community/sample?${params}`)
})
