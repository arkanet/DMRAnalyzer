"""Small synthetic capture; no recordings or personal radio IDs."""

import binascii
import io
import zipfile


def _finish(body):
    return bytes(body) + (binascii.crc_hqx(bytes(body), 0) ^ 0x5A5A).to_bytes(2, "big")


def aloha(site, network=9):
    body = bytearray.fromhex("99680100000000000000")
    code = (2 << 14) | (network << 10) | (site << 2) | 3
    body[5:7] = code.to_bytes(2, "big")
    return _finish(body)


def neighbor(source, destination, channel, network=9, hytera=True):
    body = bytearray(10)
    body[:3] = bytes((0xA8, 0x68 if hytera else 0, 6 << 3))
    neighbor_code = (2 << 12) | (network << 8) | destination
    value = int.from_bytes(body, "big") | (neighbor_code << (80 - 21 - 14))
    body = bytearray(value.to_bytes(10, "big"))
    code = (2 << 14) | (network << 10) | (source << 2) | 3
    body[5:7] = code.to_bytes(2, "big")
    p2 = (0x800000 | channel << 11 | 0x480) if hytera else channel
    body[7:10] = p2.to_bytes(3, "big")
    return _finish(body)


def make_demo():
    result = io.BytesIO()
    channels = {1: 101, 2: 111, 3: 131, 4: 141}
    frequencies = {1: 420100000, 2: 420225000, 3: 420475000}
    with zipfile.ZipFile(result, "w", zipfile.ZIP_DEFLATED) as archive:
        for site, frequency in frequencies.items():
            lines = ["DECODED Message Logger", ""]
            for i in range(6):
                lines.append(f"20260101 1200{i:02d},PASSED,CC:{site} HYTERA ALOHA LARGE NETWORK:9 SITE:{site} " + aloha(site).hex().upper())
                for destination, channel in channels.items():
                    if destination != site:
                        frame = neighbor(site, destination, channel)
                        lines.append(f"20260101 1200{i:02d},PASSED,CC:{site} HYTERA NEIGHBOR LARGE NETWORK:9 SITE:{destination} MSG:" + frame.hex().upper())
            archive.writestr(f"20260101_120000_{frequency}_Hz_demo_decoded_messages.log", "\n".join(lines) + "\n")
    return result.getvalue()
