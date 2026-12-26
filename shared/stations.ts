/** A radio station found in the directory. */
export interface FoundStation {
  name: string
  /** The stream itself, ready to be played. */
  url: string
  country: string
  tags: string[]
  codec: string
  /** In kbit/s; 0 when the directory doesn't know. */
  bitrate: number
}
