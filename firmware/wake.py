# Wake word: with it switched on in the portal, the robot streams its microphone to the server all
# the time (about 32 KB a second over Wi-Fi), and the server listens for the wake word. When it hears
# it, it tells the robot to look up and listen, records the question, and sends back the answer.
#
# Only one thing may use the microphone at a time, so this task owns it while it runs, and stops it
# while the robot speaks (so it doesn't hear itself).
import json

try:
    import asyncio
except ImportError:
    import uasyncio as asyncio

import net
from audio import CHUNK, _to16, peak

STUCK_S = 5         # how long the server may take no sound before the connection is given up on


class WakeStream:
    def __init__(self, robot):
        self.robot = robot
        self.connected = False
        self.inbox = []
        self.writer = None

    def enabled(self):
        w = self.robot.cfg.get('wake') or {}
        server = self.robot.server
        if server and server.route == 'away' and not server.link.get('wake', True):
            return False        # switched off for while it is away (it is a steady stream of data)
        return bool(w.get('enabled')) and self.robot.audio is not None

    async def run(self):
        while True:
            if self.enabled() and self.robot.server:
                try:
                    await self.session()
                except Exception as e:
                    print('wake stream:', e)
                self.connected = False
                self.writer = None
                asked = [m for m in self.inbox if m.get('event') == '_listen']
                if asked and not self.robot.busy:
                    # The talk button was pressed just as the connection went: the press still counts.
                    asyncio.create_task(self.robot.converse(None, asked[-1]['send']['talk']))
                del self.inbox[:]
                await asyncio.sleep_ms(5000)
            else:
                await asyncio.sleep_ms(2000)

    def request_listen(self, talk=False):
        """The talk button, or the portal's Listen command: record a question without the wake word
        (`talk`: and stay in conversation after it)."""
        self.inbox.append({'event': '_listen', 'send': {'type': 'listen', 'talk': talk}})

    def tell(self, what):
        """About the question it is listening to: 'talk' (it begins a conversation) or 'enough' (never mind)."""
        self.inbox.append({'event': '_tell', 'send': {'type': what}})

    async def _send_json(self, obj):
        data = json.dumps(obj).encode()
        self.writer.write(b'J' + bytes((len(data) & 0xFF, len(data) >> 8)) + data)
        await self._sent()

    async def _sent(self):
        """Waits for what was written to be on its way, but not for ever. A connection that died
        without a word (the Wi-Fi dropped, the robot was carried out of range) takes nothing more
        and says nothing for minutes, and all that time the talk button would be handing its
        presses to a connection nobody is listening on."""
        try:
            await asyncio.wait_for(self.writer.drain(), STUCK_S)
        except asyncio.TimeoutError:
            raise OSError('the connection takes no more sound')

    def _tone(self, moment, mic):
        """A tone with the microphone let go of, so it isn't sent along as something somebody said.
        Returns the microphone, or None when it has to be opened again."""
        if self.robot.has_tone(moment):
            if mic:
                mic.deinit()
                mic = None
            self.robot.tone(moment)
        return mic

    async def _receive(self, reader):
        while True:
            line = await reader.readline()
            if not line:
                self.inbox.append({'event': '_closed'})
                return
            try:
                self.inbox.append(json.loads(line))
            except ValueError:
                pass

    async def session(self):
        robot = self.robot
        me = net.identity()
        port = robot.cfg['wake'].get('port', 8097)
        if robot.server.secure():
            # Through the server's encrypted door (at home, or by way of the away address).
            reader, writer = await robot.server.open_wake()
        else:
            robot.server._check()       # (the hello below carries the secret)
            reader, writer = await asyncio.open_connection(robot.server.host, port)
        self.writer = writer
        del self.inbox[:]       # (what was meant for the connection before this one)
        writer.write((json.dumps({'id': me['id'], 'secret': me['secret'], 'rate': 16000}) + '\n').encode())
        await writer.drain()
        hello = json.loads(await asyncio.wait_for(reader.readline(), 10))
        if not hello.get('ok'):
            print('wake stream refused:', hello.get('message'))
            writer.close()
            await asyncio.sleep_ms(25000)
            return
        self.connected = True
        print('wake word listening')
        receiver = asyncio.create_task(self._receive(reader))
        audio = robot.audio
        raw = bytearray(CHUNK * 4)
        pcm = bytearray(CHUNK * 2)
        head = b'A' + bytes(((CHUNK * 2) & 0xFF, (CHUNK * 2) >> 8))
        mic = None
        sreader = None
        quiet = 0
        try:
            while self.enabled():
                # Messages from the server, handled between reads so the microphone has one owner.
                while self.inbox:
                    msg = self.inbox.pop(0)
                    kind = msg.get('event')
                    if kind == '_closed':
                        return
                    if kind in ('_listen', '_tell'):
                        await self._send_json(msg['send'])
                    elif kind == 'wake':
                        robot.stop_show()
                        robot.poke('voice')
                        robot.mode = 'listening'
                        robot.face.neural(False)
                        robot.face.set('listening')
                        robot.chest.play('listening')
                        if not msg.get('word') or robot.cfg['wake'].get('chime', True):
                            mic = self._tone('start', mic)
                    elif kind == 'again':
                        # It has answered, and listens for what you say to that.
                        if not robot.busy:
                            robot.poke('voice')
                            robot.look_listening(True)
                            mic = self._tone('start', mic)
                    elif kind == 'got':
                        # It heard you, and works out the words.
                        robot.thinking(True)
                        mic = self._tone('heard', mic)
                    elif kind == 'thinking':
                        robot.thinking(True)
                    elif kind == 'idle':
                        listened = robot.mode == 'listening'
                        robot.idle(not robot.reading())
                        if listened:        # nobody spoke, or it was told never mind
                            mic = self._tone('nothing', mic)
                    elif kind == 'reply' and not msg.get('say') and not msg.get('audio'):
                        # A voice, but no words in it, and nobody waiting for an answer.
                        robot.idle(not robot.reading())
                        mic = self._tone('nothing', mic)
                        await self._send_json({'type': 'ready'})
                    elif kind == 'reply':
                        if mic:
                            mic.deinit()
                            mic = None
                        await robot.say(msg.get('say', ''), msg.get('audio'), msg.get('expression'), msg.get('chest'), msg.get('gesture'), None, msg.get('eyes'), None, msg.get('card'))
                        robot.after(msg.get('after'))
                        await self._send_json({'type': 'ready'})
                if robot.busy:
                    # Someone else is using the speaker or the microphone right now.
                    if mic:
                        mic.deinit()
                        mic = None
                    await asyncio.sleep_ms(50)
                    quiet += 1
                    if quiet >= 200:
                        # Ten seconds without sound (a long answer, a song): a word to say that the
                        # connection is still in use, or whatever is in between may drop it.
                        quiet = 0
                        await self._send_json({'type': 'ping'})
                    continue
                quiet = 0
                try:
                    if mic is None:
                        mic = audio._mic(16)
                        sreader = asyncio.StreamReader(mic)
                        await asyncio.wait_for(sreader.readinto(raw), 2)  # the first moments are a pop
                    n = await asyncio.wait_for(sreader.readinto(raw), 2)
                except asyncio.TimeoutError:
                    # The microphone gave nothing for two seconds: let go of it and start it afresh,
                    # rather than wait here for ever while the talk button does nothing.
                    print('wake stream: the microphone went quiet')
                    if mic:
                        mic.deinit()
                        mic = None
                    continue
                samples = n // 4
                if not samples:
                    continue
                _to16(raw, pcm, samples, audio.mic_shift)
                if robot.mode == 'listening':
                    # It was called and is taking in what is said: the mouth and the chest show it hears.
                    robot.face.hear(min(255, peak(pcm, samples) >> 6))
                    robot.chest.hear(robot.face.life.heard)
                if samples == CHUNK:
                    writer.write(head)
                    writer.write(pcm)
                else:
                    writer.write(b'A' + bytes(((samples * 2) & 0xFF, (samples * 2) >> 8)))
                    writer.write(bytes(pcm[:samples * 2]))
                await self._sent()
        finally:
            receiver.cancel()
            if mic:
                mic.deinit()
            self.connected = False
            try:
                writer.close()
                await writer.wait_closed()
            except Exception:
                pass
