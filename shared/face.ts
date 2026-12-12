// The face on the round GC9A01 screen. The portal draws these as SVG (RobotFace.vue) and the firmware
// draws them with MicroPython's framebuf (firmware/face.py); both follow the same geometry, in the
// screen's own 240 x 240 pixels, so the preview matches the robot.

export const expressions = [
  { key: 'neutral', label: 'Neutral', emoji: '🙂' },
  { key: 'happy', label: 'Happy', emoji: '😊' },
  { key: 'sad', label: 'Sad', emoji: '😢' },
  { key: 'angry', label: 'Angry', emoji: '😠' },
  { key: 'surprised', label: 'Surprised', emoji: '😮' },
  { key: 'sleepy', label: 'Sleepy', emoji: '😴' },
  { key: 'thinking', label: 'Thinking', emoji: '🤔' },
  { key: 'listening', label: 'Listening', emoji: '👂' },
  { key: 'love', label: 'Love', emoji: '😍' },
  { key: 'wink', label: 'Wink', emoji: '😉' },
] as const

export type ExpressionKey = (typeof expressions)[number]['key']
export const expressionKeys = expressions.map((e) => e.key) as unknown as [ExpressionKey, ...ExpressionKey[]]

/** Where things sit on the 240 x 240 screen. */
export const faceGeometry = {
  size: 240,
  eyeY: 108,
  eyeSpacing: 48, // from the centre to each eye's centre
  eyeWidth: 52,
  eyeHeight: 82,
  eyeRadius: 20,
  mouthY: 178,
}

export const gestures = [
  { key: 'none', label: 'None' },
  { key: 'flap', label: 'Flap arms' },
  { key: 'wave', label: 'Wave' },
  { key: 'shake', label: 'Shake head' },
  { key: 'look_left', label: 'Look left' },
  { key: 'look_right', label: 'Look right' },
  { key: 'dance', label: 'Dance' },
  { key: 'droop', label: 'Droop arms' },
  { key: 'center', label: 'Back to rest' },
] as const

export type GestureKey = (typeof gestures)[number]['key']
export const gestureKeys = gestures.map((g) => g.key) as unknown as [GestureKey, ...GestureKey[]]
