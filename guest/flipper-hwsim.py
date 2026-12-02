#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Create and delete named virtual radios using the guest's hwsim family."""

import errno
import re
import socket
import struct
import sys

HEADER = struct.Struct("=IHHII")
ATTRIBUTE = struct.Struct("=HH")
CTRL_FAMILY, CTRL_GET_FAMILY, CTRL_FAMILY_ID, CTRL_FAMILY_NAME = 16, 3, 1, 2
HWSIM_NEW, HWSIM_DELETE, HWSIM_NAME, HWSIM_NO_VIF = 4, 5, 17, 18
REQUEST, ACK, ERROR = 1, 4, 2


def attribute(kind, payload=b""):
    length = ATTRIBUTE.size + len(payload)
    return ATTRIBUTE.pack(length, kind) + payload + bytes(-length % 4)


def request(sock, family, command, attributes, flags, sequence):
    payload = struct.pack("=BBH", command, 1, 0) + attributes
    sock.sendto(HEADER.pack(HEADER.size + len(payload), family, flags, sequence, 0)
                + payload, (0, 0))
    while True:
        reply = sock.recv(65536)
        offset = 0
        while offset + HEADER.size <= len(reply):
            length, kind, _, serial, _ = HEADER.unpack_from(reply, offset)
            if length < HEADER.size or offset + length > len(reply):
                raise ValueError("Invalid kernel netlink response")
            data = reply[offset + HEADER.size:offset + length]
            offset += (length + 3) & ~3
            if serial != sequence:
                continue
            if kind == ERROR:
                status, = struct.unpack_from("=i", data)
                if status < 0:
                    raise OSError(-status, errno.errorcode.get(-status, "netlink error"))
                return b""
            return data


def main():
    action, name = sys.argv[1:]
    if action not in ("add", "remove") or not re.fullmatch(r"f[wc]net[1-9][0-9]?(?:-c[1-4])?-[1-9][0-9]{0,8}", name):
        raise ValueError("Invalid virtual radio name or action")
    with socket.socket(socket.AF_NETLINK, socket.SOCK_RAW, 16) as sock:
        sock.bind((0, 0))
        sock.settimeout(4)
        reply = request(sock, CTRL_FAMILY, CTRL_GET_FAMILY,
                        attribute(CTRL_FAMILY_NAME, b"MAC80211_HWSIM\0"), REQUEST, 1)
        offset = 4
        while offset + ATTRIBUTE.size <= len(reply):
            length, kind = ATTRIBUTE.unpack_from(reply, offset)
            if length < ATTRIBUTE.size:
                break
            if kind == CTRL_FAMILY_ID:
                family, = struct.unpack_from("=H", reply, offset + ATTRIBUTE.size)
                break
            offset += (length + 3) & ~3
        else:
            raise OSError("Kernel has no hwsim family")
        name_attribute = attribute(HWSIM_NAME, name.encode() + b"\0")
        if action == "add":
            request(sock, family, HWSIM_NEW, name_attribute + attribute(HWSIM_NO_VIF), REQUEST | ACK, 2)
        else:
            try:
                request(sock, family, HWSIM_DELETE, name_attribute, REQUEST | ACK, 2)
            except OSError as error:
                if error.errno != errno.ENODEV:
                    raise


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError) as error:
        sys.exit(f"hwsim: {error}")
