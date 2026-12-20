"""Small synthetic capture; no recordings or personal radio IDs."""

import binascii
import csv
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
            # Event IDs are synthetic; duplicate rows model duration updates.
            out = io.StringIO(newline="")
            writer = csv.writer(out)
            writer.writerow(('TIMESTAMP','EVENT','PROTOCOL','FROM','TO','CHANNEL_NUMBER','FREQUENCY','TIMESLOT','DETAILS','EVENT_ID'))
            src = 1001 if site in (1,2) else 1003
            tg = 40 if site == 1 else 164 if site == 2 else 16777215
            for second in (0,1,2):
                writer.writerow((f'2026:01:01:12:00:0{second}','Group Call','DMR',src,tg,'',f'{frequency/1e6:.5f}','TS:2','CHANNEL GRANT',f'demo-{site}'))
            if site == 1:
                writer.writerow(('2026:01:01:12:00:03','Group Call','DMR',src,9999,'',f'{frequency/1e6:.5f}','TS:2','CHANNEL GRANT','demo-custom'))
            archive.writestr(f'20260101_120000_{frequency}_Hz_demo_call_events.log',out.getvalue())
    return result.getvalue()


def make_motorola_demo():
    """Three synthetic families; numbers have no relation to a recorded network."""
    from .mototrbo import crc8_remainder

    def value(width, fields):
        result = 0
        for start, length, number in fields:
            result |= number << (width - start - length)
        return result

    def csbk(op, fid, fields):
        return _finish(value(80, [(0, 8, 0x80 | op), (8, 8, fid), *fields]).to_bytes(10, "big")).hex().upper()

    def slc(fields):
        v = value(28, fields) << 8
        return f"{v | crc8_remainder(v):09X}"

    def line(label, raw):
        return "20260101 120000,PASSED," + label + " MSG:" + raw

    result = io.BytesIO()
    with zipfile.ZipFile(result, "w", zipfile.ZIP_DEFLATED) as archive:
        for site, dest, hz, dest_lcn in ((1, 2, 450100000, 110), (2, 1, 450225000, 100)):
            code = (3 << 14) | (1 << 12) | (site << 2) | 3
            dst = (3 << 12) | (1 << 10) | dest
            lines = [line("CC:1 CSBK CAPACITY-MAX ALOHA", csbk(25, 16, [(40, 16, code)]))] * 4
            lines += [line("CC:1 CSBK NEIGHBOR", csbk(40, 0, [(16, 5, 6), (21, 14, dst), (40, 16, code), (68, 12, dest_lcn)]))] * 3
            lines += [line("CC:1 CSBK CAP-MAX MODE:ADVANTAGE CHANNEL UPDATE", csbk(34, 16, [(16, 12, 120), (28, 10, 1)]))]
            archive.writestr(f"capmax_{hz}_Hz_demo.log", "\n".join(lines))
        lines = [line("SLC MOTOROLA CAP+ SITE:1 REST LSN:4 LCN:2", slc([(0, 4, 15), (4, 8, 16), (15, 5, 4), (20, 5, 1)]))] * 4
        lines += [line("CC:2 CSBK CAP+ NEIGHBORS", csbk(59, 16, [(19, 5, 4), (25, 4, 1), (29, 3, 1), (32, 4, 2), (36, 4, 8)]))] * 3
        lines += [line("CC:2 CSBK CAP+ SITE STATUS", csbk(62, 16, [(16, 2, 3), (19, 5, 4), (24, 8, 0x80)]))]
        archive.writestr("capplus_460500000_Hz_demo.log", "\n".join(lines))
        archive.writestr("capplus_460500000_Hz_call_events.log",
                         "TIMESTAMP,EVENT,PROTOCOL,FROM,TO,EVENT_ID\n"
                         "2026:01:01:12:00:00,Group Call,DMR,1001,40,cap-demo-1\n"
                         "2026:01:01:12:00:01,Group Call,DMR,1002,321,cap-demo-2\n")
        lines = [line("SLC MOTOROLA CON+ CONTROL CHANNEL NETWORK:12 SITE:2", slc([(0, 4, 10), (4, 12, 12), (16, 8, 2)]))] * 4
        lines += [line("CC:3 CSBK CON+ NEIGHBORS", csbk(1, 6, [(16, 8, 3), (24, 8, 13)]))] * 3
        lines += [line("CC:3 CSBK CON+ VOICE CHANNEL USER", csbk(3, 6, [(64, 5, 31)]))]
        archive.writestr("conplus_461500000_Hz_demo.log", "\n".join(lines))
    return result.getvalue()


def make_tetra_demo():
    """Rendered, synthetic V+D broadcasts; no subscriber or key material."""
    result = io.BytesIO()
    with zipfile.ZipFile(result, 'w', zipfile.ZIP_DEFLATED) as archive:
        for la, carrier, cc, other_la, other_carrier in ((101,2436,32,102,2448),(102,2448,40,101,2436)):
            hz = 400_000_000 + carrier*25000
            rows = []
            for i in range(4):
                stamp=f'20260101 1200{i:02d},PASSED,'
                rows += [stamp+f'TS1 FN1 SYNC CC:{cc} TN:1 FN:1 MN:1 MCC:222 MNC:24 CELL LOAD:LOW',
                         stamp+f'TS1 FN2 SYSINFO MAIN CARRIER:{carrier} FREQUENCY:{hz/1e6:.5f} MHz LA:{la} SERVICES:[VOICE, PACKET DATA]',
                         stamp+f'TS1 FN3 D-NWRK-BROADCAST SSI:16777215 NEIGHBOURS:[CELL:1 CARRIER:{other_carrier} LOAD:LOW LA:{other_la}][CELL:2 CARRIER:2500 LOAD:LOW LA:103]']
            archive.writestr(f'synthetic_{hz}_Hz_decoded_messages.log','\n'.join(rows)+'\n')
        archive.writestr('synthetic_460900000_Hz_call_events.log',
            'TIMESTAMP,DURATION_MS,PROTOCOL,EVENT,FROM,TO,CHANNEL_NUMBER,FREQUENCY,TIMESLOT,DETAILS,EVENT_ID\n'
            '2026:01:01:12:00:01,1000,TETRA,Group Call,1234,88,,460.900000,TS:1,GSSI:88,1\n')
    return result.getvalue()
