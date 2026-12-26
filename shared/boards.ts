// The boards a pico-bot can be built on, and which pin does what on each. The firmware page shows
// these as a wiring table and writes them into config.py; every pin can be changed there.
import { z } from 'zod'
import { buttonKeys } from './buttons'

export type BoardKey = 'pico_w' | 'pico2_w' | 'esp32s3' | 'firebeetle2_s3'
export const boardKeys = ['pico_w', 'pico2_w', 'esp32s3', 'firebeetle2_s3'] as const satisfies readonly BoardKey[]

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
  { key: 'servo_left', label: 'Signal', part: 'Servo 1: left arm' },
  { key: 'servo_right', label: 'Signal', part: 'Servo 2: right arm' },
  { key: 'touch_pin', label: 'OUT', part: 'Touch pad (TTP223)' },
  { key: 'touch_sda', label: 'SDA', part: 'Touch (CST816S on touch screens)' },
  { key: 'touch_scl', label: 'SCL', part: 'Touch (CST816S on touch screens)' },
  { key: 'talk_button', label: 'Button to GND', part: 'Talk button (optional)' },
  { key: 'presence_pin', label: 'OUT', part: 'Presence sensor (RD-04)' },
  { key: 'enc_clk', label: 'CLK', part: 'Volume knob (KY-040)' },
  { key: 'enc_dt', label: 'DT', part: 'Volume knob (KY-040)' },
  { key: 'enc_sw', label: 'SW', part: 'Volume knob (KY-040)' },
  { key: 'btn_left', label: 'I/O', part: 'Touch button, left (TTP223)' },
  { key: 'btn_center', label: 'I/O', part: 'Touch button, center (TTP223)' },
  { key: 'btn_right', label: 'I/O', part: 'Touch button, right (TTP223)' },
]

/** One pin on a board's edge, for the wiring picture. `gpio` is what config.py calls it. */
export interface HeaderPin {
  label: string
  gpio?: number
  kind?: 'power' | 'ground' | 'other'
}

export interface Board {
  key: BoardKey
  label: string
  chip: string
  short: string
  /** Which flashing guide fits: the Pico way (drag a .uf2), or esptool for ESP32-S3 boards. */
  family: 'rp2' | 'esp32s3'
  micropython: string
  thonnyInterpreter: string
  pins: Record<string, number>
  /** Size of the drawing buffer the firmware may use, in pixels per side, for the neural network animation. */
  neuralSize: number
  /** MicroPython's SPI bus number for the screen. */
  lcdSpiId: number
  /** How a pin is written on this board: "GP10", "GPIO 10", or the silkscreen name. */
  pinPrefix: string
  /** The name printed next to a pin on the board, when it isn't just its number (FireBeetle: 4 is "A0"). */
  silkscreen?: Record<number, string>
  /** Where the 5 V parts (matrix, amplifier, servos) take their power. */
  power5v: string
  /** The talk button when talk_button is -1 or the board's own button pin. */
  buttonName: string
  /** Pins that are on the board's edge but busy with something on the board itself, and why. */
  shared?: { pins: number[]; what: string; advice: string }
  /** The two rows of header pins, top (USB end) to bottom, as seen from the front. Draws the wiring picture. */
  header?: { left: HeaderPin[]; right: HeaderPin[] }
  /** Name in the parts list. */
  buyName: string
  notes: string[]
}

const rp2Pins = {
  lcd_sck: 10, lcd_mosi: 11, lcd_cs: 9, lcd_dc: 8, lcd_rst: 12, lcd_bl: 13,
  mx_clk: 2, mx_din: 3, mx_cs: 1, np_pin: 7,
  mic_sck: 16, mic_ws: 17, mic_sd: 18,
  amp_bclk: 20, amp_lrc: 21, amp_din: 22,
  servo_left: 15, servo_right: 27,
  touch_pin: 28, touch_sda: 4, touch_scl: 5,
  // -1: use the BOOTSEL button on the board itself as the talk button.
  talk_button: -1,
  presence_pin: 26, enc_clk: 6, enc_dt: 14, enc_sw: 19,
  // GP4 and GP5 are the touch screen's: with one fitted, give the buttons other pins.
  btn_left: 0, btn_center: 4, btn_right: 5,
}

// The Pico W's 40 pins, pin 1 (GP0) at the top left with the USB plug pointing up.
const picoHeader: Board['header'] = {
  left: [0, 1, 'GND', 2, 3, 4, 5, 'GND', 6, 7, 8, 9, 'GND', 10, 11, 12, 13, 'GND', 14, 15].map(headerPin('GP')),
  right: ['VBUS', 'VSYS', 'GND', '3V3_EN', '3V3', 'VREF', 28, 'GND', 27, 26, 'RUN', 22, 'GND', 21, 20, 19, 18, 'GND', 17, 16].map(headerPin('GP')),
}

function headerPin(prefix: string) {
  return (p: number | string): HeaderPin => {
    if (typeof p === 'number') return { label: `${prefix}${p}`, gpio: p }
    if (p === 'GND') return { label: p, kind: 'ground' }
    if (/^(VBUS|VSYS|VCC|3V3|5V)$/.test(p)) return { label: p, kind: 'power' }
    return { label: p, kind: 'other' }
  }
}

const rp2Common = {
  lcdSpiId: 1,
  pinPrefix: 'GP',
  power5v: 'VBUS (pin 40)',
  buttonName: 'BOOTSEL button',
  header: picoHeader,
}

// DFRobot FireBeetle 2 ESP32-S3 (DFR0975, ESP32-S3-WROOM-1-N16R8), from DFRobot's wiki pinout.
// The screen uses the same pins as the board's own GDI display connector, so a DFRobot GDI screen
// would work too. GPIO 1, 2 and 4-8 also go to the camera connector (CAM): pico-bot puts only the
// optional parts there, so a robot without sound, servos and touch can keep the camera plugged in.
const fbSilk: Record<number, string> = {
  0: 'D9', 1: 'SDA', 2: 'SCL', 3: 'D2', 4: 'A0', 5: 'A1', 6: 'A2', 7: 'D5', 8: 'A3', 9: 'D7', 10: 'A4', 11: 'A5',
  12: 'D12', 13: 'D11', 14: 'D10', 15: 'MOSI', 16: 'MISO', 17: 'SCK', 18: 'D6', 21: 'D13', 38: 'D3', 43: 'TX', 44: 'RX', 47: 'D14',
}
const fbPin = (p: number | string): HeaderPin => (typeof p === 'number' ? { label: fbSilk[p] ?? `IO${p}`, gpio: p } : headerPin('')(p))

export const boards: Board[] = [
  {
    key: 'pico_w',
    label: 'Raspberry Pi Pico W',
    chip: 'RP2040',
    short: 'Pico W',
    family: 'rp2',
    micropython: 'https://micropython.org/download/RPI_PICO_W/',
    thonnyInterpreter: 'MicroPython (Raspberry Pi Pico)',
    pins: rp2Pins,
    neuralSize: 120,
    ...rp2Common,
    buyName: 'Raspberry Pi Pico W (or Pico WH, with pins)',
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
    family: 'rp2',
    micropython: 'https://micropython.org/download/RPI_PICO2_W/',
    thonnyInterpreter: 'MicroPython (Raspberry Pi Pico)',
    pins: rp2Pins,
    neuralSize: 160,
    ...rp2Common,
    buyName: 'Raspberry Pi Pico 2 W',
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
    family: 'esp32s3',
    micropython: 'https://micropython.org/download/ESP32_GENERIC_S3/',
    thonnyInterpreter: 'MicroPython (ESP32)',
    pins: {
      lcd_sck: 12, lcd_mosi: 11, lcd_cs: 10, lcd_dc: 9, lcd_rst: 14, lcd_bl: 21,
      mx_clk: 6, mx_din: 7, mx_cs: 5, np_pin: 4,
      mic_sck: 15, mic_ws: 16, mic_sd: 17,
      amp_bclk: 40, amp_lrc: 41, amp_din: 42,
      servo_left: 2, servo_right: 47,
      touch_pin: 13, touch_sda: 8, touch_scl: 18,
      talk_button: 0,
      presence_pin: 1, enc_clk: 39, enc_dt: 38, enc_sw: 48,
      // The touch screen's two pins, and the BOOT button's. (GPIO 43/44 go to the USB chip on many of these boards.)
      btn_left: 8, btn_center: 18, btn_right: 0,
    },
    neuralSize: 200,
    lcdSpiId: 2,
    pinPrefix: 'GPIO ',
    power5v: '5V pin',
    buttonName: 'BOOT button',
    buyName: 'ESP32-S3 N16R8 dev board (DevKitC-1 style)',
    notes: [
      'Flash the SPIRAM_OCT ("Octal-SPIRAM") build of MicroPython: the N16R8 has octal PSRAM.',
      'GPIO 35, 36 and 37 belong to the PSRAM, and GPIO 19/20 are the USB port; leave them free.',
      'GPIO 0 is the BOOT button, which doubles as the talk button once the robot is running.',
      'Plenty of memory, so the neural network animation is drawn larger.',
    ],
  },
  {
    key: 'firebeetle2_s3',
    label: 'FireBeetle 2 ESP32-S3',
    chip: 'DFRobot DFR0975 · 16 MB flash, 8 MB PSRAM',
    short: 'FireBeetle 2',
    family: 'esp32s3',
    micropython: 'https://micropython.org/download/ESP32_GENERIC_S3/',
    thonnyInterpreter: 'MicroPython (ESP32)',
    pins: {
      // The screen on the GDI connector's own pins.
      lcd_sck: 17, lcd_mosi: 15, lcd_cs: 18, lcd_dc: 3, lcd_rst: 38, lcd_bl: 21,
      mx_clk: 12, mx_din: 11, mx_cs: 10, np_pin: 11,
      mic_sck: 13, mic_ws: 14, mic_sd: 16,
      amp_bclk: 9, amp_lrc: 4, amp_din: 5,
      servo_left: 7, servo_right: 8,
      touch_pin: 1, touch_sda: 1, touch_scl: 2,
      talk_button: 0,
      // The last free pins: IO6 and IO47, and the two touch pins (IO1 is the touch pad's, IO2 the touch
      // screen's). With a touch pad fitted as well, give the sensor another pin on the Build page.
      presence_pin: 1, enc_clk: 6, enc_dt: 47, enc_sw: 2,
      // TX and RX are free, because this board's USB port is on the chip itself. The third shares IO0 with BOOT.
      btn_left: 43, btn_center: 44, btn_right: 0,
    },
    neuralSize: 200,
    lcdSpiId: 2,
    pinPrefix: 'IO',
    silkscreen: fbSilk,
    power5v: 'VCC pin, the USB 5 V',
    buttonName: 'BOOT button',
    shared: {
      pins: [1, 2, 4, 5, 6, 7, 8],
      what: 'the camera connector (CAM)',
      advice: 'pico-bot doesn\'t use the camera. Unplug its ribbon cable (flip up the dark latch on the CAM connector, slide the cable out) before you wire these, or the camera fights the speaker, servos and touch for the pins.',
    },
    header: {
      left: ['RST', '3V3', 'NC', 'GND', 'NC', 17, 15, 16, 2, 1, 0, 9, 18, 7, 38, 3, 43, 44].map(fbPin),
      right: ['VCC', 'D+', 'D-', 47, 11, 10, 8, 6, 5, 4, 21, 12, 13, 14].map(fbPin),
    },
    buyName: 'DFRobot FireBeetle 2 ESP32-S3 (DFR0975, N16R8)',
    notes: [
      'Flash the SPIRAM_OCT ("Octal-SPIRAM") build of MicroPython: its ESP32-S3-WROOM-1-N16R8 module has 8 MB of octal PSRAM.',
      'The screen goes on the same pins as the board\'s GDI display connector. The backlight shares IO21 with the little green LED, so the small onboard LED lights up with the screen.',
      'Speaker, arm servos and touch use pins that also go to the camera connector. Unplug the camera if you fit any of them; the face screen, chest matrix and microphone never touch the camera\'s pins. IO6 (A2) is spare.',
      'The BOOT button (IO0) doubles as the talk button once the robot is running. TX and RX (IO43/44) are only used by the touch buttons.',
      'A volume knob goes on IO6, IO47 and IO2, a presence sensor on IO1: the last free pins. IO1 is also where a touch pad would go, so a robot with both needs the arm-servo pins (IO7/IO8) for one of them.',
      'Power the MAX7219, amplifier and servos from VCC, and everything else from 3V3. One USB-C port does power, flashing and Thonny.',
    ],
  },
]

export function board(key: string): Board {
  return boards.find((b) => b.key === key) ?? boards[0]!
}

/** A robot's board as a person would say it ("FireBeetle 2"), or what the robot sent if it's not one we know. */
export function boardName(key: string | null | undefined): string | null {
  if (!key) return null
  return boards.find((b) => b.key === key)?.label ?? key
}

export interface FittedParts {
  matrix: 'max7219' | 'ws2812' | 'none'
  audio: boolean
  servos: boolean
  touch: 'none' | 'pad' | 'cst816s'
  presence?: boolean
  knob?: boolean
  buttons?: boolean
}

/** The wires that matter for what's fitted. Parts that aren't fitted may share a pin with ones that are. */
export function usedPins(parts: FittedParts): PinDef[] {
  return pinDefs.filter((p) => {
    if (p.key.startsWith('mx_')) return parts.matrix === 'max7219'
    if (p.key === 'np_pin') return parts.matrix === 'ws2812'
    if (p.key.startsWith('mic_') || p.key.startsWith('amp_')) return parts.audio
    if (p.key.startsWith('servo_')) return parts.servos
    if (p.key === 'touch_pin') return parts.touch === 'pad'
    if (p.key === 'touch_sda' || p.key === 'touch_scl') return parts.touch === 'cst816s'
    if (p.key === 'talk_button') return parts.audio
    if (p.key.startsWith('btn_')) return Boolean(parts.buttons)
    if (p.key === 'presence_pin') return Boolean(parts.presence)
    if (p.key.startsWith('enc_')) return Boolean(parts.knob)
    return true
  })
}

/** Every pin of a board that a part can go on: on its edge, and not needed by the board itself. */
export function boardPins(b: Board): number[] {
  const edge = b.header ? [...b.header.left, ...b.header.right].flatMap((p) => (p.gpio === undefined ? [] : [p.gpio])) : null
  const all = edge ?? Array.from({ length: 49 }, (_, n) => n)
  // The same pins firmware/inputs.py refuses: the Pico's Wi-Fi chip, the ESP32-S3's memory and USB port.
  // (GPIO 22 to 25 don't exist on an ESP32-S3; 45 and 46 decide how it starts.)
  const own = b.family === 'rp2' ? [23, 24, 25, 29] : [19, 20, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 45, 46]
  return all.filter((n) => !own.includes(n) && (b.family !== 'rp2' || n <= 28)).sort((x, y) => x - y)
}

/** The words for what is on a pin: "Microphone (INMP441) SD" is "the microphone". */
export function pinOwner(key: string): string {
  if (key.startsWith('lcd_')) return 'the screen'
  if (key.startsWith('mx_') || key === 'np_pin') return 'the chest lights'
  if (key.startsWith('mic_')) return 'the microphone'
  if (key.startsWith('amp_')) return 'the speaker'
  if (key.startsWith('servo_')) return 'the arms'
  if (key.startsWith('touch_')) return 'the touch sensor'
  if (key === 'talk_button') return 'the talk button'
  if (key === 'presence_pin') return 'the presence sensor'
  if (key.startsWith('enc_')) return 'the volume knob'
  if (key.startsWith('btn_')) return `the ${key.slice(4)} touch button`
  return 'another part'
}

/**
 * What a running robot has on which pin: what it says itself (firmware 0.19 and later), or else the
 * usual pins of its board for the parts it has. Without the parts that are moved on its page (the
 * sensor, the knob, the buttons): those are free to be moved. `sure`: the robot said so itself.
 */
export function pinsTaken(boardKey: string | null | undefined, capabilities: Record<string, unknown>): { taken: Record<number, string>; sure: boolean } {
  const told = capabilities.pins
  if (told && typeof told === 'object' && !Array.isArray(told)) {
    const taken: Record<number, string> = {}
    for (const [pin, what] of Object.entries(told)) if (/^\d{1,2}$/.test(pin) && typeof what === 'string') taken[Number(pin)] = what.slice(0, 40)
    return { taken, sure: true }
  }
  const b = boards.find((x) => x.key === boardKey)
  if (!b) return { taken: {}, sure: false }
  const matrix = capabilities.matrix === 'ws2812' || capabilities.matrix === 'none' ? capabilities.matrix : 'max7219'
  const touch = capabilities.touch === 'pad' || capabilities.touch === 'cst816s' ? capabilities.touch : 'none'
  const taken: Record<number, string> = {}
  for (const p of usedPins({ matrix, touch, audio: Boolean(capabilities.audio), servos: Boolean(capabilities.servos) })) {
    const n = b.pins[p.key] ?? -1
    if (n >= 0) taken[n] = pinOwner(p.key)
  }
  // (The board's own button talks, with or without a microphone.)
  if ((b.pins.talk_button ?? -1) >= 0) taken[b.pins.talk_button!] ??= 'the talk button'
  return { taken, sure: false }
}

/** Why a part can't go on this pin of a running robot, or null. A touch button may take over the talk button's pin. */
export function pinTrouble(b: Board, n: number, taken: Record<number, string>, button = false): string | null {
  if (n < 0) return null
  if (taken[n] && !(button && taken[n] === 'the talk button')) return `${pinName(b, n)} is already used by ${taken[n]}.`
  if (!boardPins(b).includes(n)) return `${pinName(b, n)} can't be used on a ${b.label}.`
  return null
}

/** A button may sit on the talk button's own pin: it takes over from it, and both then do the same thing. */
export const sharesTalkButton = (keys: string[]): boolean => keys.every((k) => k === 'talk_button' || k.startsWith('btn_')) && keys.filter((k) => k !== 'talk_button').length === 1

/** How a pin reads on the board: "GP10", "GPIO 10", or "A0 · IO4" where the board prints a name. */
export function pinName(b: Board, n: number, key?: string): string {
  if (n < 0) return b.buttonName
  if (key === 'talk_button' && n === b.pins.talk_button) return `${b.buttonName} (${b.pinPrefix}${n})`
  const silk = b.silkscreen?.[n]
  return silk ? `${silk} · ${b.pinPrefix}${n}` : `${b.pinPrefix}${n}`
}

export const firmwareRequest = z.object({
  board: z.enum(boardKeys),
  robotName: z.string().min(1).max(40),
  // Empty is fine: the robot then opens its own hotspot and asks for the Wi-Fi there.
  wifiSsid: z.string().max(64),
  wifiPassword: z.string().max(64),
  /** Where the robot finds this server, e.g. http://192.168.1.20:8095 */
  serverUrl: z.string().url(),
  matrix: z.enum(['max7219', 'ws2812', 'none']),
  audio: z.boolean(),
  servos: z.boolean(),
  touch: z.enum(['none', 'pad', 'cst816s']),
  /** A presence sensor (RD-04) and a volume knob (KY-040): off unless ticked. */
  presence: z.boolean().default(false),
  knob: z.boolean().default(false),
  /** The three touch buttons on the base, and which of them rest high (active low). */
  buttons: z.boolean().default(false),
  buttonsHigh: z.array(z.enum(buttonKeys)).max(3).optional(),
  pins: z.record(z.string(), z.number().int().min(-1).max(48)),
})
export type FirmwareRequest = z.infer<typeof firmwareRequest>

/** Everything a part needs besides its signal wires: power, ground, and the mistakes people make with it. */
export interface PartGuide {
  key: 'screen' | 'max7219' | 'ws2812' | 'mic' | 'amp' | 'servos' | 'touch' | 'touchscreen' | 'presence' | 'knob' | 'buttons'
  name: string
  /** Which pins from pinDefs are this part's signal wires. */
  pins: string[]
  power: '3V3' | '5V'
  /** Power and ground, pin by pin as printed on the part. */
  supply: string
  /** Worth knowing before soldering. */
  notes: string[]
}

export const partGuides: PartGuide[] = [
  { key: 'screen', name: 'Face screen (GC9A01, 1.28" round)', pins: ['lcd_sck', 'lcd_mosi', 'lcd_cs', 'lcd_dc', 'lcd_rst', 'lcd_bl'], power: '3V3', supply: 'VCC to 3V3, GND to GND.', notes: ['Screens print different names for the same pins: SCL is also SCK or CLK, SDA is also MOSI or DIN, RES is RST, BLK is BL.', 'Keep its wires under 15 cm. Longer ones need a lower LCD_BAUD in config.py.'] },
  { key: 'max7219', name: 'Chest matrix (MAX7219 8x8 module)', pins: ['mx_clk', 'mx_din', 'mx_cs'], power: '5V', supply: 'VCC to 5 V, GND to GND.', notes: ['Use the row of pins on the IN side (its middle pin says DIN), not the OUT side (DOUT).', 'CLK and CS sit next to each other and are the pair most often swapped. Board test 4 finds that.', 'It needs 5 V: on 3V3 it stays dark or flickers.', 'If you put a level shifter (74HCT125 or 74AHCT125) between the board and the module, the chip needs power too: pin 14 to 5 V, pin 7 to GND, enable pins 1, 4, 10 and 13 to GND.'] },
  { key: 'ws2812', name: 'Chest matrix (WS2812 8x8 colour panel)', pins: ['np_pin'], power: '5V', supply: '5V to 5 V, GND to GND.', notes: ['The wire goes to the DIN (data in) corner, not DOUT.', 'At full white the panel can draw over 2 A; the robot keeps it to about a third.'] },
  { key: 'mic', name: 'Microphone (INMP441)', pins: ['mic_sck', 'mic_ws', 'mic_sd'], power: '3V3', supply: 'VDD to 3V3, GND to GND, L/R to GND.', notes: ['Never 5 V: it destroys the microphone.', 'L/R must go to GND; left loose, it may send nothing.', 'Mount it away from the speaker, with its small hole facing out.'] },
  { key: 'amp', name: 'Speaker amplifier (MAX98357A) and speaker', pins: ['amp_bclk', 'amp_lrc', 'amp_din'], power: '5V', supply: 'Vin to 5 V, GND to GND. Speaker on the two output terminals (+ and -).', notes: ['Neither speaker wire goes to GND.', 'Leave SD and GAIN unconnected.', 'A 4 or 8 ohm speaker of 2 to 3 W, 28 to 40 mm across.'] },
  { key: 'servos', name: 'Arm servos (2x SG90 or MG90S)', pins: ['servo_left', 'servo_right'], power: '5V', supply: 'Red to 5 V, brown (or black) to GND, orange (or yellow) to the pin.', notes: ['Put a 470 to 1000 µF capacitor across 5 V and GND close to the servos (the leg by the stripe goes to GND).', 'Use a 5 V 2 A supply. A computer\'s USB socket dips when the arms move, and the board restarts.'] },
  { key: 'touch', name: 'Touch pad (TTP223)', pins: ['touch_pin'], power: '3V3', supply: 'VCC to 3V3, GND to GND, I/O (or SIG, OUT) to the pin.', notes: ['It works through 2 to 3 mm of plastic, so it can sit inside the head.'] },
  { key: 'touchscreen', name: 'Touch screen (CST816S, on screens sold as "touch")', pins: ['touch_sda', 'touch_scl'], power: '3V3', supply: 'Shares the screen\'s VCC and GND.', notes: ['Its INT and RST pins stay unconnected.'] },
  { key: 'presence', name: 'Presence sensor (Ai-Thinker RD-04)', pins: ['presence_pin'], power: '3V3', supply: 'VIN to 3V3, GND to GND, OUT to the pin.', notes: ['SDA, SCL and IIC_EN stay unconnected.', 'Radar sees through plastic, thin wood and desks: aim it at your chair.'] },
  { key: 'knob', name: 'Volume knob (KY-040 rotary encoder)', pins: ['enc_clk', 'enc_dt', 'enc_sw'], power: '3V3', supply: '+ to 3V3 (not 5 V), GND to GND.', notes: ['Turning the wrong way is a switch on the robot\'s page, not a re-solder.'] },
  { key: 'buttons', name: 'Touch buttons (3x TTP223)', pins: ['btn_left', 'btn_center', 'btn_right'], power: '3V3', supply: 'VCC to 3V3 (not 5 V: the pins take 3.3 V), GND to GND, I/O to the pin.', notes: [
    'What each one does is set on the portal\'s Buttons page. Left and right are as you look at the robot.',
    'A TTP223 rests low as it is sold. On an ESP32-S3, the one on IO0 must rest high instead, or the board waits for new firmware at power-on: bridge its AHLB pad (usually marked A) and leave "rests high" on for it. It then works together with the BOOT button.',
    'Leave the TOG pad (usually marked B) open, or every touch counts as half a press.',
    'Put a resistor of about 1 k in the wires to IO0 and IO43. IO43 sends text while the board starts, and pressing BOOT joins IO0 to GND; the resistor keeps the two sides from fighting.',
    'Don\'t touch the button on IO0 while you switch the robot on.',
    'They feel for changes from how things were at power-on, so mount them before you judge them. After about 12 seconds without a touch the first one can take a fifth of a second to be felt.',
  ] },
]

/** The part guides for what is fitted. */
export function fittedGuides(parts: FittedParts): PartGuide[] {
  return partGuides.filter((g) => {
    if (g.key === 'screen') return true
    if (g.key === 'max7219' || g.key === 'ws2812') return parts.matrix === g.key
    if (g.key === 'mic' || g.key === 'amp') return parts.audio
    if (g.key === 'servos') return parts.servos
    if (g.key === 'touch') return parts.touch === 'pad'
    if (g.key === 'touchscreen') return parts.touch === 'cst816s'
    if (g.key === 'presence') return Boolean(parts.presence)
    if (g.key === 'knob') return Boolean(parts.knob)
    return Boolean(parts.buttons)
  })
}
