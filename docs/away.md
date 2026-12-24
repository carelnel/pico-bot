# Taking the robot away from home

The robot talks to a server that stays at home. From version 0.12 it can also reach that server
from somewhere else: the office, a friend's house, your phone's hotspot. Everything it sends
that way is encrypted, and the same encryption can be switched on at home.

All of it is on one page of the portal, **Connections → Away from home**, which has the same
steps as below with your own addresses filled in, a **Test** button and a **Try it now** button.

## How it works

- The server has a second port, the **robots' door** (8098). It speaks HTTPS, has only the
  routes a robot uses, and lets in only robots you have already paired. The portal is not there.
- You give that door an address on the internet with a tunnel. These steps use **Tailscale
  Funnel**, which is free, needs no change to your router and brings a real certificate.
- The robot tries **home first**. When home can't be reached it uses the **away address**, and
  while away it looks for home once a minute and goes back by itself.
- Away, the robot checks the certificate of the address (Let's Encrypt, which Funnel uses) before
  it sends anything. At home with encryption on, it accepts exactly one certificate: the one your
  server made for itself.

## What you need

- A server on 0.12 or later, and the robot updated to 0.12 **while it is still at home**.
- Tailscale on any machine in your home network that is always on. It does not have to be the
  machine pico-bot runs on: a separate Proxmox container with Tailscale is fine.
- Where the robot is going: Wi-Fi that needs only a name and a password, on **2.4 GHz**. A
  phone's hotspot works (on an iPhone switch on *Maximise Compatibility*; on Android choose the
  2.4 GHz band). Wi-Fi that opens a sign-in page first (hotels, many guest networks) will not
  work, and some office networks block devices they don't know: take the hotspot as plan B.

## Set it up

1. **In the Tailscale admin console** (login.tailscale.com), under **DNS**, switch on
   **MagicDNS** and **HTTPS Certificates**.
2. **On the machine that runs Tailscale**, point Funnel at the robots' door. Use the address of
   the pico-bot server in your home network (the portal's page shows the exact command):

   ```
   tailscale funnel --bg https+insecure://192.168.1.50:8098
   ```

   The first time, Tailscale prints a link to approve Funnel for your tailnet: open it, approve,
   and run the command again. `https+insecure` only means that Tailscale does not check the
   door's home-made certificate on the short hop inside your own network; the traffic on that
   hop is still encrypted. If Tailscale runs on the pico-bot machine itself, use
   `https+insecure://localhost:8098`.
3. `tailscale funnel status` shows the address, something like
   `https://tailscale.your-tailnet.ts.net`. **Type it into the portal** under *The away address*
   and press **Test**. Five things are checked: the address answers, it leads to this server's
   door, a robot will accept its certificate, a connection that stays open gets through (the
   wake word needs that), and the portal is *not* reachable there.
4. Switch **Use it when home can't be reached** on and save. Each robot picks the setting up at
   its next check-in, within seconds.
5. Press **Try it now** next to a robot. It uses the away address for five minutes although it
   is at home: out to the internet and back in through the tunnel. Talk to it. If that works,
   the only new thing at the office is the Wi-Fi.
6. **Teach it the other Wi-Fi** before you leave: the robot's page, **Wi-Fi & update**, add the
   office network or your phone's hotspot. (If you forget: with no known Wi-Fi in reach it shows
   a QR code after about a minute, and you can add the network from your phone.)

To take it down again: `tailscale funnel reset` on the Tailscale machine, and switch the away
address off in the portal.

**Point the tunnel at 8098, never at the portal's port (8095).** If it does end up there, the
portal refuses what comes in through Funnel, and the Test says so.

## At the office

Switch it on. It joins the Wi-Fi, looks for home for a few seconds, then goes through the away
address; the portal shows **Away, encrypted** next to it. The first connection takes a few
seconds longer than at home (it sets its clock from the internet first, then checks the
certificate). Answers take a little longer than at home, because each one travels home and back.

- **Wake word while away** is a steady stream of sound, about 115 MB an hour. On a phone's
  data plan you may want it off: there is a switch for exactly that, and the talk button and
  touch still work.
- **Pairing a new robot** only works at home. The door does not answer robots it doesn't know.
- Back home it finds the server within about a minute and uses the home connection again.

## What keeps it safe

- **The robot only tells its own server who it is.** On a Wi-Fi where it has never found its
  server, the address the server has at home may belong to anybody. The robot asks that address
  to prove it is the server, without giving anything away, and says nothing more to it unless it
  can. The same happens when the Wi-Fi changes while the robot is running. With no away address
  set, it simply waits (it looks offline) until it is back on a network where its server answers.
- **The away address must show the right certificate**: one for exactly that name, signed by
  Let's Encrypt. Anything else at that address is refused before the robot sends a word.
- **The door is for paired robots.** Strangers get "not here", cannot start a pairing, and
  cannot crowd a robot out: a connection that does not show it is a paired robot within 20
  seconds is closed, and when many arrive at once the ones that waited longest make way.
- **If a robot is lost or stolen, remove it** on its page in the portal. Its secret stops
  working at that moment and a wake word connection it had open is closed. The robot also holds
  the names and passwords of the Wi-Fi networks you taught it, so change your Wi-Fi password if
  that worries you.

## Encryption at home

*Encrypt at home too* makes robots use the door inside your own network as well. It comes
switched off, for two reasons: your Wi-Fi's password already encrypts what is in the air, and
encryption costs a small board time, roughly a second or two before each answer starts on an
ESP32-S3, more on a Pico W. Switch it on if other people share your network, or simply because you
would rather. A robot that can't manage the encrypted connection (too little memory, say) falls
back to the plain one rather than going silent, and leaves a note on **Diagnostics**. Robots on
firmware older than 0.12 keep using the plain connection.

## If it doesn't work

| What you see | Check |
| --- | --- |
| Test: "The address answers" fails | `tailscale funnel status` on the Tailscale machine. Is Funnel approved? Did the address change (a renamed machine gets a new name)? |
| Test: "leads to this server's robot door" fails | The tunnel points somewhere else. It must end at `https+insecure://<server>:8098` |
| Test: "The portal stays private" fails | The tunnel points at the portal's port. `tailscale funnel reset`, then the command from step 2 |
| The page says the door could not be opened | Something else uses port 8098. Set `DOOR_PORT` in `/etc/pico-bot/pico-bot.env`, restart, and use that port in the tunnel command. A firewall on the server must let it through from the Tailscale machine: `ufw allow 8098/tcp` |
| Works with *Try it now*, not at the office | The office Wi-Fi: wrong band (5 GHz only), a sign-in page, or unknown devices blocked. Try the phone's hotspot |
| The robot shows it is offline at the office | Its page in the portal shows when it was last seen and on which network. No trace at all means it never got onto the Wi-Fi |
| It stays offline on a Wi-Fi name that is new at home (a new router) | It waits for its server to prove itself there, and finds it by itself within a minute. That needs the server on 0.12 or later and the robot still paired in the portal. If you removed it there as well, copy its files onto it again by cable |
| Slow or stuttering speech on a hotspot | Weak mobile signal. Switch the wake word off for away, which frees most of the connection |
