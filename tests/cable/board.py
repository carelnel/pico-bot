# A pretend board on the end of the cable: MicroPython's unix port in a terminal of its own, with
# what a real board has around it. Bytes on stdin are what the computer sends, bytes on stdout what
# the board answers.
#
#   python3 board.py <micropython> <folder with the board's files> <folder with stub modules>
#
# Ctrl+D restarts MicroPython on a board ("soft reboot") and ends it on a computer. So here it is
# started again: without main.py when the raw prompt was in use, with main.py otherwise, exactly as
# a board does. A program that calls machine.bootloader() ends this one with code 43, as if the
# port went away.
import os
import pty
import select
import signal
import sys
import termios

micropython, folder, stubs = sys.argv[1:4]
here = os.path.dirname(os.path.abspath(__file__))
env = dict(os.environ, MICROPYPATH=':'.join(('', stubs, '.frozen')))
raw = False         # which prompt was in use


def start(program):
    master, slave = pty.openpty()
    mode = termios.tcgetattr(slave)
    mode[0] &= ~(termios.ICRNL | termios.IXON)
    mode[1] &= ~termios.OPOST
    mode[3] &= ~(termios.ECHO | termios.ICANON)
    termios.tcsetattr(slave, termios.TCSANOW, mode)
    pid = os.fork()
    if pid == 0:
        os.setsid()
        os.close(master)
        import fcntl
        fcntl.ioctl(slave, termios.TIOCSCTTY, 0)
        for n in (0, 1, 2):
            os.dup2(slave, n)
        os.chdir(folder)
        os.execve(micropython, [micropython, '-X', 'heapsize=24M'] + (['-i', 'main.py'] if program else []), env)
    os.close(slave)
    return pid, master


last = 0


def out(data):
    """A board ends every line with \\r\\n; a program on a computer with \\n alone."""
    global last
    done = bytearray()
    for b in data:
        if b == 10 and last != 13:
            done.append(13)
        done.append(b)
        last = b
    os.write(1, done)


def has_main():
    return os.path.exists(os.path.join(folder, 'main.py'))


pid, tty = start(has_main() and '--quiet' not in sys.argv)
hush = False        # a board that comes back in the raw prompt doesn't show the ordinary one first
held = b''
while True:
    ready, _, _ = select.select([0, tty], [], [])
    if 0 in ready:
        data = os.read(0, 65536)
        if not data:
            os.kill(pid, signal.SIGKILL)
            sys.exit(0)
        for b in data:
            if b == 1:
                raw = True
            elif b == 2:
                raw = False
        while data:
            data = data[os.write(tty, data[:1024]):]
    if tty in ready:
        try:
            data = os.read(tty, 65536)
        except OSError:
            data = b''
        if data:
            if hush:
                held += data
                at = held.find(b'>>> ')
                if at < 0:
                    continue
                os.write(tty, b'\x01')
                data, held, hush = held[at + 4:], b'', False
            out(data)
            continue
        _, status = os.waitpid(pid, 0)
        code = os.waitstatus_to_exitcode(status)
        os.close(tty)
        if code == 43:
            sys.exit(43)
        out(b'MPY: soft reboot\r\n')
        pid, tty = start(not raw and has_main())
        hush = raw
