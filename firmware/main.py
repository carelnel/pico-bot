# Runs the robot when the board starts. To stop it in Thonny, press the red Stop button (Ctrl+C).
#
# Safe start: on boards whose USB port lives on the chip (ESP32-S3), every restart drops the
# computer's connection, so a robot that keeps crashing and restarting locks Thonny out. So:
#   - press and hold BOOT during the first 3 seconds after it starts to stay in the REPL (on an
#     ESP32-S3 don't hold BOOT while pressing RST: that's the download mode for flashing);
#   - after 3 crashes in a row (unplugging it or pressing RST doesn't count) it stops trying by
#     itself and waits in the REPL;
#   - every crash is written to error.log on the board (open it in Thonny's Files view).
# Typing `import main` in Thonny's Shell starts it by hand; then a crash never restarts the board.
import sys
import time

FAILS = 'boot_fails'
MAX_FAILS = 3


def _read_fails():
    try:
        with open(FAILS) as f:
            return int(f.read() or 0)
    except (OSError, ValueError):
        return 0


def _write_fails(n):
    try:
        with open(FAILS, 'w') as f:
            f.write(str(n))
    except OSError:
        pass


def _boot_held():
    try:
        import config
        pin = config.PINS.get('talk_button', -1)
    except Exception:
        pin = 0
    try:
        if pin is None or pin < 0:
            import rp2
            return rp2.bootsel_button() == 1
        import machine
        return machine.Pin(pin, machine.Pin.IN, machine.Pin.PULL_UP).value() == 0
    except Exception:
        return False


def _log(e):
    print('pico-bot crashed:')
    sys.print_exception(e)
    try:
        import os
        try:
            if os.stat('error.log')[6] > 8000:
                os.rename('error.log', 'error.old.log')
        except OSError:
            pass
        with open('error.log', 'a') as f:
            f.write('--- %d s after start\n' % (time.ticks_ms() // 1000))
            sys.print_exception(e, f)
    except Exception:
        pass


def _fresh_power():
    # Plugged in, or the RST button: a person did that, so it isn't a crash. A crash ends in
    # machine.reset() or a panic, which the chip reports as a soft (or watchdog) reset.
    try:
        import machine
        return machine.reset_cause() in (machine.PWRON_RESET, machine.HARD_RESET)
    except Exception:
        return False


def start(at_boot):
    fails = _read_fails()
    if at_boot and _fresh_power():
        fails = 0
    if at_boot:
        if fails >= MAX_FAILS:
            print('pico-bot crashed %d times in a row, so it did not start. See error.log.' % fails)
            print('Fix the cause, then type "import main" to try again (that also resets the count).')
            return
        print('pico-bot starts in 3 s. Hold BOOT (or press Ctrl+C) to stay in the REPL.')
        for _ in range(30):
            if _boot_held():
                print('BOOT is held: not starting. Type "import main" to start.')
                return
            time.sleep_ms(100)
    else:
        fails = 0          # started by hand: begin counting afresh
    _write_fails(fails + 1)  # cleared once the robot has run for a while; a hard crash leaves it counted
    try:
        import picobot
        picobot.run()
    except KeyboardInterrupt:
        _write_fails(0)
        print('Stopped (Ctrl+C). Type "import main" or press reset to start again.')
    except Exception as e:
        _log(e)
        if at_boot and fails + 1 < MAX_FAILS:
            print('Restarting in 10 s (Ctrl+C to stay in the REPL).')
            time.sleep(10)
            import machine
            machine.reset()
        print('Not restarting. Type "import main" to try again.')


start(__name__ == '__main__')
