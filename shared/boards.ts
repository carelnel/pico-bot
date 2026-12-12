// The boards a pico-bot can be built on, and which pin does what on each. The firmware page shows
// these as a wiring table and writes them into config.py; every pin can be changed there.
import { z } from 'zod'

export type BoardKey = 'pico_w' | 'pico2_w' | 'esp32s3'

export interface PinDef {
  key: string
  label: string
  part: string
  /** A pin that has to sit right after another one (the RP2040's I2S needs WS = BCLK + 1). */
  note?: string
}

export const pinDefs: PinDef[] = [
  { key: 'lcd_sck', label: 'SCL / SCK', part: 'Face screen (GC9A01)' },
  { key: 'lcd_mosi', label: 'SDA / DIN', part: 'Face screen (GC9A01)' },
  { key: 'lcd_cs', label: 'CS', part: 'Face screen (GC9A01)' },
  { key: 'lcd_dc', label: 'DC', part: 'Face screen (GC9A01)' },
  { key: 'lcd_rst', label: 'RST', part: 'Face screen (GC9A01)' },
  { key: 'lcd_bl', label: 'BL (backlight)', part: 'Face screen (GC9A01)' },
  { key: 'mx_clk', label: 'CLK', part: 'Chest matrix (MAX7219)' },
  { key: 'mx_din', label: 'DIN', part: 'Chest matrix (MAX7219)' },
  { key: 'mx_cs', label: 'CS', part: 'Chest matrix (MAX7219)' },
  { key: 'np_pin', label: 'DIN', part: 'Chest matrix (WS2812, instead of MAX7219)' },
  { key: 'mic_sck', label: 'SCK', part: 'Microphone (INMP441)' },
  { key: 'mic_ws', label: 'WS', part: 'Microphone (INMP441)', note: 'Pico: must be SCK + 1' },
  { key: 'mic_sd', label: 'SD', part: 'Microphone (INMP441)' },
  { key: 'amp_bclk', label: 'BCLK', part: 'Speaker amp (MAX98357A)' },
  { key: 'amp_lrc', label: 'LRC', part: 'Speaker amp (MAX98357A)', note: 'Pico: must be BCLK + 1' },
  { key: 'amp_din', label: 'DIN', part: 'Speaker amp (MAX98357A)' },
  { key: 'servo_neck', label: 'Signal', part: 'Servo 1: neck' },
  { key: 'servo_left', label: 'Signal', part: 'Servo 2: left arm' },
  { key: 'servo_right', label: 'Signal', part: 'Servo 3: right arm' },
  { key: 'touch_pin', label: 'OUT / INT', part: 'Touch (TTP223 pad, or CST816S INT)' },
  { key: 'touch_sda', label: 'SDA', part: 'Touch (CST816S on touch screens)' },
  { key: 'touch_scl', label: 'SCL', part: 'Touch (CST816S on touch screens)' },
  { key: 'talk_button', label: 'Button to GND', part: 'Talk button (optional)' },
]

export interface Board {
  key: BoardKey
  label: string
  chip: string
  short: string
  micropython: string
  thonnyInterpreter: string
  pins: Record<string, number>
  /** Size of the drawing buffer the firmware may use, in pixels per side, for the neural network animation. */
  neuralSize: number
  notes: string[]
}

const rp2Pins = {
  lcd_sck: 10, lcd_mosi: 11, lcd_cs: 9, lcd_dc: 8, lcd_rst: 12, lcd_bl: 13,
  mx_clk: 2, mx_din: 3, mx_cs: 1, np_pin: 7,
  mic_sck: 16, mic_ws: 17, mic_sd: 18,
  amp_bclk: 20, amp_lrc: 21, amp_din: 22,
  servo_neck: 14, servo_left: 15, servo_right: 27,
  touch_pin: 28, touch_sda: 4, touch_scl: 5,
  // -1: use the BOOTSEL button on the board itself as the talk button.
  talk_button: -1,
}

export const boards: Board[] = [
  {
    key: 'pico_w',
    label: 'Raspberry Pi Pico W',
    chip: 'RP2040',
    short: 'Pico W',
    micropython: 'https://micropython.org/download/RPI_PICO_W/',
    thonnyInterpreter: 'MicroPython (Raspberry Pi Pico)',
    pins: rp2Pins,
    neuralSize: 120,
    notes: [
      'Needs the "W" (wireless) model. A plain Raspberry Pi Pico has no Wi-Fi, so it cannot talk to the server.',
      'GP23, GP24, GP25 and GP29 are used by the Wi-Fi chip; leave them free.',
      'The BOOTSEL button doubles as the talk button once the robot is running.',
      'Memory is tight (264 KB). Precompiling the firmware with mpy-cross helps if you see MemoryError.',
    ],
  },
  {
    key: 'pico2_w',
    label: 'Raspberry Pi Pico 2 W',
    chip: 'RP2350',
    short: 'Pico 2 W',
    micropython: 'https://micropython.org/download/RPI_PICO2_W/',
    thonnyInterpreter: 'MicroPython (Raspberry Pi Pico)',
    pins: rp2Pins,
    neuralSize: 160,
    notes: [
      'Same pins as the Pico W, with twice the memory (520 KB), so animations can be bigger.',
      'GP23, GP24, GP25 and GP29 are used by the Wi-Fi chip; leave them free.',
      'The BOOTSEL button doubles as the talk button once the robot is running.',
    ],
  },
  {
    key: 'esp32s3',
    label: 'ESP32-S3 N16R8',
    chip: 'ESP32-S3 (16 MB flash, 8 MB PSRAM)',
    short: 'ESP32-S3',
    micropython: 'https://micropython.org/download/ESP32_GENERIC_S3/',
    thonnyInterpreter: 'MicroPython (ESP32)',
    pins: {
      lcd_sck: 12, lcd_mosi: 11, lcd_cs: 10, lcd_dc: 9, lcd_rst: 14, lcd_bl: 21,
      mx_clk: 6, mx_din: 7, mx_cs: 5, np_pin: 4,
      mic_sck: 15, mic_ws: 16, mic_sd: 17,
      amp_bclk: 40, amp_lrc: 41, amp_din: 42,
      servo_neck: 1, servo_left: 2, servo_right: 47,
      touch_pin: 13, touch_sda: 8, touch_scl: 18,
      talk_button: 0,
    },
    neuralSize: 200,
    notes: [
      'Flash the SPIRAM_OCT ("Octal-SPIRAM") build of MicroPython: the N16R8 has octal PSRAM.',
      'GPIO 35, 36 and 37 belong to the PSRAM, and GPIO 19/20 are the USB port; leave them free.',
      'GPIO 0 is the BOOT button, which doubles as the talk button once the robot is running.',
      'Plenty of memory, so the neural network animation is drawn larger.',
    ],
  },
]

export function board(key: string): Board {
  return boards.find((b) => b.key === key) ?? boards[0]!
}

export const firmwareRequest = z.object({
  board: z.enum(['pico_w', 'pico2_w', 'esp32s3']),
  robotName: z.string().min(1).max(40),
  wifiSsid: z.string().min(1).max(64),
  wifiPassword: z.string().max(64),
  /** Where the robot finds this server, e.g. http://192.168.1.20:8095 */
  serverUrl: z.string().url(),
  matrix: z.enum(['max7219', 'ws2812', 'none']),
  audio: z.boolean(),
  servos: z.boolean(),
  touch: z.enum(['none', 'pad', 'cst816s']),
  pins: z.record(z.string(), z.number().int().min(-1).max(48)),
})
export type FirmwareRequest = z.infer<typeof firmwareRequest>
