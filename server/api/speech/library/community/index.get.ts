import { libraryJson } from '../../../../utils/voiceLibrary'

// Voices other people have published on Hugging Face for Piper: a search of what is there now.
export default defineEventHandler((event) => {
  const query = getQuery(event)
  const params = new URLSearchParams({
    q: String(query.q ?? '').slice(0, 80),
    language: /^[a-z]{2,3}$/.test(String(query.language ?? '')) ? String(query.language) : '',
    sort: ['downloads', 'likes', 'lastModified'].includes(String(query.sort)) ? String(query.sort) : 'downloads',
  })
  return libraryJson(`/community?${params}`)
})
