// Puts MicroPython on an ESP32-S3 through the browser, with Espressif's own flasher (esptool-js).
// It is only loaded when somebody flashes: it is by far the biggest thing on the page.
import type { ESPLoader as EspLoader, Transport as EspTransport } from 'esptool-js'
import type { CablePort } from './line'
import { imageTrouble } from '~~/shared/espimage'
import { CableError, isChipItself } from './line'

export interface FlashReport { stage: 'connecting' | 'erasing' | 'writing' | 'done'; percent: number }

/** Wipes the board and writes `image` to it. The port must be closed; it is closed again afterwards. */
export async function flash(port: CablePort, image: Uint8Array, report: (r: FlashReport) => void, log: (line: string) => void = () => {}): Promise<void> {
  const trouble = imageTrouble(image)
  if (trouble) throw new CableError(trouble)
  const { ESPLoader, Transport } = await import('esptool-js')
  const transport: EspTransport = new Transport(port as never, false)
  transport.trace = () => {} // (it writes everything to the browser's console otherwise)
  let connected = false
  try {
    report({ stage: 'connecting', percent: 0 })
    // The chip's own USB port is as fast as it is, whatever number it is given, and changing the
    // number means closing and opening it: only worth it on boards with a separate USB chip.
    const usb = isChipItself(port)
    const loader = new ESPLoader({ transport, baudrate: usb ? 115200 : 460800, romBaudrate: 115200, terminal: { clean() {}, writeLine: log, write: log } })
    let chip: string
    try {
      chip = await loader.main()
      connected = true
    } catch (error) {
      log(String(error))
      if (/open/i.test((error as Error).message) && !/packet|sync|connect/i.test((error as Error).message)) throw new CableError('The port could not be opened. Something else is using it, most likely Thonny: close it and try again.', 'refused')
      if (loader.chip && !/^(ESP32-S3)$/i.test(loader.chip.CHIP_NAME)) throw new CableError(`This board has another chip (${loader.chip.CHIP_NAME}). Setting up from the browser puts MicroPython on an ESP32-S3 only.`)
      if (loader.chip) throw new CableError('The board answered and then fell silent. Hold BOOT, tap RST, let go of BOOT, and try again. If it happens twice, try another USB cable.', 'silent')
      throw new CableError('The board is not in download mode. Hold BOOT, tap RST, let go of BOOT, and try again.', 'silent')
    }
    if (!/ESP32-S3/i.test(chip)) throw new CableError(`This board has another chip (${chip}). Setting up from the browser puts MicroPython on an ESP32-S3 only.`)
    if (usb) await calmWatchdogs(loader)
    report({ stage: 'erasing', percent: 0 })
    await loader.writeFlash({
      fileArray: [{ data: image, address: 0 }],
      flashMode: 'keep', flashFreq: 'keep', flashSize: 'keep',
      eraseAll: true, compress: true,
      reportProgress: (_file, written, total) => report({ stage: 'writing', percent: Math.min(100, Math.round((written / total) * 100)) }),
    })
    report({ stage: 'done', percent: 100 })
    await restartChip(loader, usb).catch((error) => log(String(error)))
  } catch (error) {
    if (error instanceof CableError) throw error
    log(String(error))
    throw new CableError(connected ? 'The cable dropped out while MicroPython was being written. Nothing is broken: put the board in download mode (hold BOOT, tap RST, let go of BOOT) and try again, with another USB cable if it happens twice.' : (error as Error).message, 'gone')
  } finally {
    await transport.disconnect().catch(() => {})
  }
}

// The ESP32-S3's own switches, by their addresses, as Espressif's esptool for the command line has
// them (esptool/targets/esp32s3.py). The browser's version leaves these two jobs undone.
const OPTION1 = 0x6000812c
const STRAP = 0x60004038
const WDT_CONFIG0 = 0x60008098
const WDT_CONFIG1 = 0x6000809c
const WDT_PROTECT = 0x600080b0
const WDT_KEY = 0x50d83aa1
const SWD_CONFIG = 0x600080b4
const SWD_PROTECT = 0x600080b8
const SWD_KEY = 0x8f1d312a

/** Over the chip's own USB port the watchdogs of whatever ran before keep running, and would restart it halfway. */
async function calmWatchdogs(loader: EspLoader): Promise<void> {
  await loader.writeReg(WDT_PROTECT, WDT_KEY)
  await loader.writeReg(WDT_CONFIG0, 0)
  await loader.writeReg(WDT_PROTECT, 0)
  await loader.writeReg(SWD_PROTECT, SWD_KEY)
  await loader.writeReg(SWD_CONFIG, ((await loader.readReg(SWD_CONFIG)) | 0x80000000) >>> 0)
  await loader.writeReg(SWD_PROTECT, 0)
}

/** Starts what was written. If this doesn't manage it, a press on RST does. */
async function restartChip(loader: EspLoader, usb: boolean): Promise<void> {
  // MicroPython's machine.bootloader() sets a bit that keeps the chip in download mode through a restart.
  await loader.writeReg(OPTION1, 0, 1)
  // Put in download mode by hand (BOOT held): an ordinary restart over USB doesn't look at the
  // button again and it would stay there. A restart by its watchdog does look.
  if (usb && !((await loader.readReg(STRAP)) & 8)) {
    await loader.writeReg(WDT_PROTECT, WDT_KEY)
    await loader.writeReg(WDT_CONFIG1, 2000)
    await loader.writeReg(WDT_CONFIG0, ((1 << 31) | (5 << 28) | (1 << 8) | 2) >>> 0)
    await loader.writeReg(WDT_PROTECT, 0)
    await new Promise((r) => setTimeout(r, 500))
  } else {
    await loader.after('hard_reset', false)
  }
}
