#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Generate a small, bounded stream addressed only to a lab fixture."""

import ipaddress
import socket
import subprocess
import sys
import time
from urllib.request import build_opener, ProxyHandler

protocol, count, destination = sys.argv[1:]
assert ipaddress.IPv4Address(destination) in ipaddress.IPv4Network("172.30.0.0/16")
assert 1 <= int(count) <= 12
if protocol == "icmp":
    subprocess.run(["/run/kw-lower/bin/busybox", "ping", "-i", ".15", "-c", count, "-W", "1", destination],
                   stdout=subprocess.DEVNULL, check=True)
else:
    opener = build_opener(ProxyHandler({}))
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sender:
        for index in range(int(count)):
            if protocol == "http":
                with opener.open(f"http://{destination}:8080/", timeout=1) as response:
                    response.read(1024)
            elif protocol == "udp":
                sender.sendto(f"FlopaLab test datagram {index + 1}".encode(), (destination, 9000))
            else:
                sys.exit("Unsupported test protocol")
            time.sleep(0.08)
