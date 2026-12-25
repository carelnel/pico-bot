# Runs the robot when the board starts. To stop it in Thonny, press the red Stop button (Ctrl+C).
#
# Safe start: on boards whose USB port lives on the chip (ESP32-S3), every restart drops the
# computer's connection, so a robot that keeps crashing and restarting locks Thonny out. So:
#   - press and hold BOOT during the first 3 seconds after it starts to stay in the REPL (on an
#     ESP32-S3 don't hold BOOT while pressing RST: that's the download mode for flashing);
#   - every crash is written to error.log on the board (open it in Thonny's Files view);
#   - after 2 crashes in a row it undoes what most likely caused them: an update that is still on
#     trial is rolled back (ota.py), settings that were just saved are set aside
#     (settings.bad.json), pins that were just added from the portal are forgotten;
#   - after 3 crashes in a row (unplugging it or pressing RST starts the count afresh) it stops
#     trying and starts rescue mode instead (rescue.py): no face, but it is on the Wi-Fi and can be
#     updated or restarted from the portal. Thonny can connect, because nothing restarts any more.
# Typing `import main` in Thonny's Shell starts it by hand; then a crash never restarts the board.
import sys
import time

FAILS = 'boot_fails'
MAX_FAILS = 3
WINDOW_MS = 3000
RESTART_S = 10


def _read_counts():
    """(crashes in a row, starts in a row that lost power within their first minute)."""
    try:
        with open(FAILS) as f:
            parts = f.read().split()
        return int(parts[0]), (int(parts[1]) if len(parts) > 1 else 0)
    except (OSError, ValueError, IndexError):
        return 0, 0


def _write_counts(fails, quick=0):
    try:
        with open(FAILS, 'w') as f:
            f.write('%d %d' % (fails, quick))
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
    # Plugged in, the RST button, or Ctrl+D in the Shell: a person did that, so it isn't a crash.
    # A crash ends in machine.reset() or a panic. An ESP32 calls both of those HARD_RESET, a Pico
    # calls machine.reset() a watchdog reset; neither is PWRON_RESET, and that is what counts.
    try:
        import machine
        c = machine.reset_cause()
        return c == machine.PWRON_RESET or c == getattr(machine, 'SOFT_RESET', -1)
    except Exception:
        return False


def _restart(fails):
    _write_counts(fails)
    import machine
    machine.reset()


def _undo(fails, at_boot):
    """After crashes at start: take back what most likely caused them. Never lets its own trouble
    stop the robot from starting."""
    try:
        import ota
    except Exception:
        return
    try:
        j = ota.journal()
        if j and (j.get('state') != 'trial' or fails >= 2):
            interrupted = j.get('state') != 'trial'
            ota.rollback()
            if interrupted:
                ota.note('An update was interrupted', 'It lost power while changing its files, so it kept version %s. Try the update again.' % (j.get('from') or 'it had'))
            else:
                ota.note('It went back to version %s' % (j.get('from') or 'before'), 'Version %s would not start twice in a row. The crash report says why.' % (j.get('version') or ''))
            print('pico-bot: update undone, back to the version before.')
            if at_boot:
                _restart(0)     # start cleanly with the old files (this very file may be one of them)
            return
        if fails == 2:
            import os
            try:
                os.rename('settings.json', 'settings.bad.json')
                ota.note('Its saved settings were set aside', 'It crashed twice in a row at start, so it started with its built-in looks instead. The server sends the settings again.')
            except OSError:
                pass
            try:
                import json
                with open('robot.json') as f:
                    state = json.load(f)
                if state.get('partsNew'):
                    state.pop('parts', None)
                    state.pop('partsNew', None)
                    with open('robot.json.new', 'w') as f:
                        json.dump(state, f)
                    os.rename('robot.json.new', 'robot.json')
                    ota.note('The pins just added were forgotten', 'It crashed twice in a row after getting new pins for the sensor, knob or buttons. Check the pin numbers and add them again.')
            except (OSError, ValueError):
                pass
    except Exception as e:
        sys.print_exception(e)


def _rescue(fails):
    print('pico-bot crashed %d times in a row. Starting rescue mode: see error.log, or update it from the portal.' % fails)
    print('Fix the cause, then type "import main" to try again (that also resets the count). Ctrl+C stops rescue mode.')
    try:
        import rescue
        rescue.run(fails)
    except KeyboardInterrupt:
        print('Rescue mode stopped (Ctrl+C).')
    except Exception as e:
        _log(e)
        print('Rescue mode failed too. The board waits here.')


def start(at_boot):
    fails, quick = _read_counts()
    if at_boot and _fresh_power():
        fails = 0
        quick += 1          # back to 0 once it has run for a minute (picobot removes the file)
    elif not at_boot:
        fails = quick = 0   # started by hand: begin counting afresh
    _undo(fails, at_boot)
    if at_boot:
        print('pico-bot starts in 3 s. Hold BOOT (or press Ctrl+C) to stay in the REPL.')
        for _ in range(WINDOW_MS // 100):
            if _boot_held():
                print('BOOT is held: not starting. Type "import main" to start.')
                return
            time.sleep_ms(100)
        if fails >= MAX_FAILS:
            _rescue(fails)
            return
    _write_counts(fails + 1, quick)  # cleared once the robot has run for a while; a hard crash leaves it counted
    try:
        import picobot
        # Lost power several times just after starting: most likely the supply dips when the arms
        # or the speaker start up. It starts without those, and says so.
        picobot.GENTLE = quick >= 4
        picobot.run()
    except KeyboardInterrupt:
        _write_counts(0)
        print('Stopped (Ctrl+C). Type "import main" or press reset to start again.')
    except Exception as e:
        _log(e)
        if not at_boot:
            print('Not restarting. Type "import main" to try again.')
        elif fails + 1 < MAX_FAILS:
            print('Restarting in %d s (Ctrl+C to stay in the REPL).' % RESTART_S)
            time.sleep(RESTART_S)
            import machine
            machine.reset()
        else:
            _rescue(fails + 1)


start(__name__ == '__main__')
