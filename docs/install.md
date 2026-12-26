# Installing and looking after the server

The server is the robot's brain: the portal you open in a browser, and the speech service that
listens and talks. It runs on any always-on Debian or Ubuntu machine on your home network. This
page goes through a Proxmox container step by step, then everything you may want to do with it
later.

- [What it needs](#what-it-needs)
- [Make a container in Proxmox](#make-a-container-in-proxmox)
- [Install](#install)
- [Give the server a fixed address](#give-the-server-a-fixed-address)
- [Updating](#updating) · [Going back](#going-back) · [Backups](#backups) · [Moving to another machine](#moving-to-another-machine)
- [When something is wrong](#when-something-is-wrong)
- [Every command](#every-command) · [Settings](#settings) · [Where things live](#where-things-live) · [Removing it](#removing-it)

## What it needs

| | Smallest | Comfortable |
| --- | --- | --- |
| System | Debian 12 or 13, or Ubuntu 24.04, with systemd | the same |
| Processor | 1 core (64-bit Intel/AMD or ARM) | 2 cores |
| Memory | 1 GB | 2 GB |
| Disk | 4 GB free | 8 GB |
| Network | on the same network as the robots, internet for the install | the same |

The installer checks the disk before it changes anything, and says how much is missing. Without
speech (`PICO_BOT_NO_SPEECH=1`, see [Settings](#settings)) 1 GB of disk and 512 MB of memory are
enough: the robot then shows faces, the time and the weather and takes commands from the portal,
but doesn't listen or talk.

A Docker container is not a good home for it: the installer sets up systemd services, and a
Docker container usually has no systemd. Use a Proxmox container (LXC), a virtual machine or a
small computer such as a Raspberry Pi 4 or 5 with a 64-bit system.

## Make a container in Proxmox

1. In the Proxmox web page, open your storage (often **local**), then **CT Templates → Templates**,
   and download **ubuntu-24.04-standard** or **debian-12-standard**.
2. Press **Create CT** (top right) and fill in:
   - **General**: a hostname such as `pico-bot` and a password. Leave **Unprivileged container**
     and **Nesting** ticked, as they are.
   - **Template**: the one you downloaded.
   - **Disks**: 8 GB.
   - **CPU**: 2 cores.
   - **Memory**: 2048 MB.
   - **Network**: bridge `vmbr0`, IPv4 **DHCP**. (Or type a static address if you know a free one;
     then you can skip [the fixed address](#give-the-server-a-fixed-address) later.)
3. Finish, select the new container, and under **Options** set **Start at boot** to Yes, so it
   comes back after a power cut.
4. Press **Start**, open **Console**, and log in as `root` with the password you chose.

The container must be on the same network as the robots. A container on a separate VLAN or
behind NAT still works for the portal, but robots can't find the server by themselves there; set
`PUBLIC_URL` (see [Settings](#settings)).

## Install

In the container's console, as root:

```bash
apt update && apt install -y curl
curl -fsSL https://github.com/carelnel/pico-bot/releases/latest/download/install.sh -o install.sh
bash install.sh
```

The first line is needed because a fresh container doesn't have `curl`. On a machine where you
are not root, put `sudo` in front of `apt` and `bash`.

It asks one question, the port for the portal (press Enter for **8095**), and then takes two to
ten minutes depending on your internet connection. It installs its own Node.js, the portal, a
Python environment with Whisper (speech to text) and Piper (text to speech), the speech models,
and the services that start everything at boot. Nothing else on the machine is changed.

At the end it prints the address to open, such as `http://192.168.1.50:8095`, and what to do
there first. Open it in a browser on any computer or phone on your network.

If a download fails along the way it tries again by itself. If it still fails, run `bash
install.sh` again: it picks up where things are. If only the speech models failed (the installer
says so and carries on), fetch them later with `pico-bot models`.

To install without the question, or differently:

```bash
PICO_BOT_PORT=8195 bash install.sh        # another port
PICO_BOT_NO_SPEECH=1 bash install.sh      # no Whisper and Piper: small and quick
PICO_BOT_WHISPER=tiny bash install.sh     # a smaller, faster Whisper model for a slow machine
PICO_BOT_VERSION=v0.9.0 bash install.sh   # a given release
bash install.sh --tarball pico-bot-0.10.0.tar.gz   # from a release file you downloaded yourself
```

## Give the server a fixed address

Robots remember the server's address. If your router hands the server a different address after
a restart, robots look for it again on the network and usually find it, but a fixed address
spares you the wait and keeps your bookmark working.

In your router's settings, find the list of connected devices (often under *DHCP* or *LAN*),
pick the server and choose **reserve** (also called *static lease* or *always use this address*).
Every router words this differently; searching for your router's model and "reserve IP address"
finds the steps.

## Updating

```bash
update
```

That is all (as root; it is short for `pico-bot update`). It downloads the newest release, backs
up your robots and settings, swaps the program, and checks that the portal answers. If the new
version doesn't start, it puts the old one back by itself, with the data from before, and tells
you. An update that is interrupted halfway (power cut, closed window) is cleaned up the next time
you run any `pico-bot` command.

The portal's **System** page shows when a newer release is out and has an **Update the server**
button that does the same. A server installed before 0.10 gets that button after one `update`
from the console.

After the server, update the robots: each robot's page shows a card with one button when its
program is older than the server's. A robot on 0.7 or earlier needs a USB cable one last time;
the card walks through it.

`pico-bot update 0.9.0` installs a given version. `pico-bot logs update` shows what the last
updates did.

## Going back

```bash
pico-bot rollback
```

puts back the version from before the last update, together with the data as it was just before
that update. (What you changed since the update is backed up first, and the command says where.)
To go back to the old program but keep today's data, use `pico-bot rollback --keep-data`. Running
`pico-bot rollback` a second time returns to the newer version.

## Backups

Everything that is yours (robots, settings, history, voices you uploaded, your personalities) is
in one folder, `/var/lib/pico-bot`.

- Every update makes a backup first. The portal also makes one every day, and has a **Download
  backup** button on the System page for a copy on your own computer.
- **Backups somewhere else** on the System page copies each day's backup to a network drive, a
  cloud folder that speaks WebDAV (Nextcloud, ownCloud, Koofr, a Synology NAS) or a disk connected
  to the server under `/mnt` or `/media`. A copy can be locked with a password, and put back from
  the same card, whole or one part of it. Network drives need the `smbclient` package, which the
  installer adds; if the portal says it is missing, run `pico-bot update --force` once.
- `pico-bot backup` makes one now. The portal stops for a few seconds while it does.
- `pico-bot restore` lists the backups; `pico-bot restore <file>` puts one back. It asks first,
  and saves what is there now, so a restore can itself be undone.

Backups are in `/var/backups/pico-bot`; the newest five are kept. For real safety, copy one off
the machine now and then, or let Proxmox back up the whole container.

## Moving to another machine

1. On the old server: `pico-bot backup`, and copy the file it names to the new machine (for
   example with `scp`).
2. On the new machine: install as above, then `pico-bot restore /path/to/the-file.tar.gz`.
3. Turn the old server off (`systemctl disable --now pico-bot pico-bot-speech`), so the robots
   don't keep talking to it.

The robots look for the server on the network when the old address stops answering, and carry on
with the new one within a minute or two, still paired. If they don't (another network, VLAN), give
the new machine the old one's address, or connect each robot to its setup page and type the new
address.

## When something is wrong

```bash
pico-bot doctor
```

checks the services, the port, the firewall, the disk and memory, the speech models and the way
to the internet, and for everything that is wrong prints the command that fixes it. It is the
first thing to run when the portal doesn't open or robots don't show up.

| What you see | What to do |
| --- | --- |
| `curl: command not found` | `apt update && apt install -y curl`, then the install commands again |
| "Run this as root" | Log in as root, or put `sudo` in front |
| "Not enough disk space…" | Make the container's disk bigger (Proxmox: **Resources → Root Disk → Volume Action → Resize**), then run it again |
| "Couldn't reach GitHub" | The machine has no way to the internet right now. `ping -c 3 github.com` should answer. In a container, check its network settings and DNS |
| The page doesn't open in the browser | `pico-bot status` shows the address and whether the portal is answering. Then `pico-bot doctor` |
| The portal works, but robots never appear | The robots must be on the same network as the server. A firewall on the server must let TCP 8095, 8097 and 8098 and UDP 41234 through; `pico-bot doctor` checks this and prints the commands |
| It hears nothing, or doesn't talk | `pico-bot doctor` says whether the speech service runs and its models are there. `pico-bot models` downloads them again |
| A service "isn't allowed to start" (status 226) | Some containers refuse systemd's sandboxing. The installer notices and starts the services without it. To force that: `PICO_BOT_SANDBOX=off pico-bot update --force` |
| You forgot the portal's password | `pico-bot password-reset` |

For trouble with the robot itself (dark screen, no sound, wiring), see
[When something doesn't work](troubleshooting.md).

## Every command

All as root.

| Command | What it does |
| --- | --- |
| `update` | Install the newest release (short for `pico-bot update`) |
| `pico-bot update [version]` | Install the newest release, or a given one such as `0.9.0`. `--force` installs again even when it is the same version |
| `pico-bot rollback [--keep-data]` | Go back to the version before the last update |
| `pico-bot status` | Versions, address, whether the portal answers, free disk |
| `pico-bot doctor` | Check everything and say how to fix what is wrong |
| `pico-bot logs` | Follow the portal's log (Ctrl+C stops). `pico-bot logs speech` for the speech service, `pico-bot logs update` for updates |
| `pico-bot backup` | Back up robots and settings now |
| `pico-bot restore [file]` | Put a backup back; without a file, list them |
| `pico-bot models` | Download the speech models again |
| `pico-bot voice <name>` | Download a Piper voice ahead of time, such as `en_GB-alba-medium` |
| `pico-bot sim [name] [--quick]` | Start a pretend robot, to try the portal without hardware |
| `pico-bot password-reset` | Forget the portal's password |
| `pico-bot token [--remove]` | Save a GitHub token; only needed if the repository is private |
| `pico-bot uninstall [--purge]` | Remove Pico-Bot, keeping your data (`--purge`: that too) |

## Settings

Most settings are in the portal. The few that belong to the machine are in
`/etc/pico-bot/pico-bot.env`. After changing that file: `systemctl restart pico-bot`.

| Line | Meaning |
| --- | --- |
| `PORT=8095` | The portal's port |
| `PUBLIC_URL=http://192.168.1.50:8095` | The address robots use to reach the server. Only needed when the automatic guess is wrong, for instance behind NAT |
| `WAKE_PORT=8097` | Where robots stream their microphone when the wake word is on |
| `DOOR_PORT=8098` | The robots' encrypted door, for robots away from home and for encryption at home (see [Taking the robot away from home](away.md)). `PICO_BOT_DOOR=off` closes it |
| `SECURE_PORT=8099` | The portal's secure address (https), which only opens once it is switched on from the **Virtual robot** page; it exists so a browser will let that page use the microphone, and Build & flash and the USB cable page use the USB cable. `PICO_BOT_SECURE_PORTAL=off` means it can't be switched on |
| `PICO_BOT_ALLOWED_ORIGINS=https://pico.example.com` | Only behind a reverse proxy that changes the address the browser sees: the portal addresses that may change settings, separated by commas. Without a proxy, leave it out |
| `PICO_BOT_SPEEDTEST_URL=ws://ndt.example.lan:8080` | Only to run the robot's internet speed test against your own NDT server (`ws://` or `wss://`), or another list of them (`https://`), instead of Measurement Lab's. Leave it out otherwise |
| `ANTHROPIC_API_KEY=`, `OPENAI_API_KEY=` | AI keys, if you would rather keep them here than on the portal's Brain page |

These are given to the installer instead, in front of `bash install.sh` or `pico-bot update`:

| Setting | Meaning |
| --- | --- |
| `PICO_BOT_PORT` | Portal port for a first install (default 8095; an update keeps the port) |
| `PICO_BOT_VERSION` | Release to install, such as `v0.9.0` (default: the newest) |
| `PICO_BOT_WHISPER` | Whisper model to fetch at install (default `base`; `tiny` is faster) |
| `PICO_BOT_VOICE` | Piper voice to fetch at install (default `en_US-lessac-medium`) |
| `PICO_BOT_NO_SPEECH` | `1`: leave the speech service out. Remembered for later updates. To add speech afterwards: `PICO_BOT_NO_SPEECH=0 pico-bot update --force` |
| `PICO_BOT_SANDBOX` | `off`: run the services without systemd's sandboxing, for a container that refuses it (the installer does this by itself when needed). `on`: with it again |
| `PICO_BOT_KEEP_BACKUPS` | How many backups to keep (default 5) |
| `PICO_BOT_UNATTENDED` | `1`: never ask a question |
| `PICO_BOT_GITHUB_TOKEN` | A token for downloads, only if the repository is private |

## Where things live

| Path | What |
| --- | --- |
| `/opt/pico-bot` | The program: the portal, its own Node.js, the Python environment. Replaced by updates |
| `/var/lib/pico-bot` | Your data: database, voices, speech models, personalities, music |
| `/etc/pico-bot` | Settings (`pico-bot.env`) |
| `/var/backups/pico-bot` | Backups |
| `/var/log/pico-bot` | The update log. The services log to the system journal (`pico-bot logs`) |
| `/usr/local/bin/pico-bot`, `/usr/local/bin/update` | The commands |

Ports: **8095** TCP for the portal and the robots, **8097** TCP for the wake word, **8098** TCP
for the robots' encrypted door, **41234** UDP for robots finding the server. The speech service
listens on 8096 on the machine itself only. **8099** TCP is the portal again over https, closed
until you switch it on from the Virtual robot page. The portal is made for a home network: never open
8095, 8097 or 8099 to the internet. The one port made to be reached from outside is 8098, through a
tunnel, as described in [Taking the robot away from home](away.md).

Services: `pico-bot` (portal), `pico-bot-speech` (speech), `pico-bot-update.path` (waits for the
portal's update button). They run as the user `pico-bot`, not as root.

## Removing it

```bash
pico-bot uninstall
```

removes the program and its services and keeps your data, backups and settings, so installing
again picks them up. `pico-bot uninstall --purge` removes those too, after asking.

## What has been tested

The installer has an automated test that runs it under real systemd in containers: fresh
installs, updates from releases 0.1.0, 0.3.0, 0.5.2, 0.8.0 and 0.10.0, failed and damaged
downloads, a full disk, a release that doesn't start, an update interrupted halfway, rollback,
backup and restore. See [CONTRIBUTING](../CONTRIBUTING.md#the-installer). If something on your
machine goes differently from this page, that is a bug worth reporting: include the output of
`pico-bot doctor`.
