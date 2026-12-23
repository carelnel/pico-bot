# A machine like a fresh Proxmox container, for testing the installer: Debian or Ubuntu with a
# real systemd as process 1 and nothing else. Built and started by run.sh.
ARG BASE=ubuntu:24.04
FROM ${BASE} AS bare
RUN apt-get update -qq \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends systemd systemd-sysv dbus procps iproute2 ca-certificates > /dev/null \
 && test -x /sbin/init \
 && rm -rf /var/lib/apt/lists/* \
 && (systemctl mask getty.target console-getty.service systemd-logind.service systemd-udevd.service systemd-resolved.service systemd-networkd.service > /dev/null 2>&1 || true)
STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]

# The same with the installer's packages already there, so the many upgrade runs don't each
# spend a minute in apt. Only the "fresh" scenario starts from the bare one.
FROM bare AS ready
RUN apt-get update -qq \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends curl xz-utils tar ffmpeg python3 python3-venv python3-pip > /dev/null \
 && rm -rf /var/lib/apt/lists/*
