"""MOTOTRBO signalling, kept separate from Tier III channel numbering.

Field layouts are documented in docs/MOTOTRBO.md. No radio payloads are needed.
Only complete, unprotected words with independently checked CRC enter the graph.
"""

import collections
import hashlib
import re

RAW_CSBK = re.compile(r"(?:MSG:| )([0-9A-F]{24})$")
RAW_SLC = re.compile(r"MSG:([0-9A-F]{9})$")


def crc8_remainder(value):
    """MSB-first polynomial division, x^8+x^2+x+1, initial remainder zero."""
    while value.bit_length() > 8:
        value ^= 0x107 << (value.bit_length() - 9)
    return value


def field(value, width, start, length):
    return (value >> (width - start - length)) & ((1 << length) - 1)


def slot(lsn):
    return (lsn + 1) // 2, (lsn - 1) % 2 + 1


def capmax_updates(frame):
    """Return LPCNs only when a corresponding active-slot field is present."""
    v = int.from_bytes(frame, "big")
    op = frame[0] & 63
    if frame[1] != 16 or frame[0] & 64 or op not in (33, 34):
        return []
    if op == 33:
        layouts = [(16, [(32, 24), (56, 24)])]
    else:
        layouts = [(16, [(28, 10), (38, 10)]), (48, [(60, 10), (70, 10)])]
    result = []
    for offset, activity in layouts:
        channel = field(v, 96, offset, 12)
        timeslots = [i + 1 for i, (start, length) in enumerate(activity) if field(v, 96, start, length)]
        if 0 < channel < 4095 and timeslots:
            result.append((channel, timeslots, "Open System" if op == 33 else "Advantage"))
    return result


class FileCollector:
    def __init__(self, name, frequency_hz, group=None):
        self.name, self.frequency_hz = name, frequency_hz
        # Capacity Plus does not broadcast a Tier III NET identity. Default scope
        # is deliberately per file; grouping multiple sites is an operator choice.
        self.scope = group or "FILE-" + hashlib.sha256(name.encode()).hexdigest()[:10].upper()
        self.identities = collections.Counter()
        self.identity_evidence = {}
        self.cc = collections.Counter()
        self.channels, self.neighbors = {}, {}
        self.excluded = collections.Counter()
        self.unverified = {}

    def _identity(self, ident, evidence, cc=None):
        self.identities[ident] += 1
        self.identity_evidence.setdefault(ident, evidence)
        if cc is not None:
            self.cc[(ident, cc)] += 1

    def _channel(self, family, site, lsn, role, evidence):
        if not 1 <= lsn <= (30 if family == "CONNECT_PLUS" else 16):
            self.excluded["motorola_invalid_lsn"] += 1
            return
        key = family, site, lsn, role
        e = self.channels.setdefault(key, {"family": family, "site": site, "lsn": lsn,
                                         "role": role, "count": 0, "evidence": evidence})
        e["count"] += 1

    def _neighbor(self, family, source, destination, lsn, evidence):
        if not destination or source == destination:
            return
        key = family, source, destination, lsn
        e = self.neighbors.setdefault(key, {"family": family, "source": source, "destination": destination,
                                          "lsn": lsn, "count": 0, "evidence": evidence})
        e["count"] += 1

    def feed(self, line, line_no, status, crc_valid):
        evidence = {"file": self.name, "line": line_no, "timestamp": line[:15], "decoder_status": status}
        slc = RAW_SLC.search(line) if "SLC " in line else None
        if slc:
            h = slc[1]
            v = int(h, 16)
            opcode = field(v, 36, 0, 4)
            is_con = opcode == 10 and "CON+ CONTROL CHANNEL" in line
            is_cap = opcode == 15 and field(v, 36, 4, 8) == 16 and "CAP+" in line
            if not (is_con or is_cap):
                return
            if crc8_remainder(v):
                self.excluded["motorola_slc_crc_bad"] += 1
                return
            evidence.update(raw=h, integrity="CRC8")
            if is_con:
                self._identity(("CONNECT_PLUS", field(v, 36, 4, 12), field(v, 36, 16, 8)), evidence)
            else:
                site = field(v, 36, 20, 5)
                self._identity(("CAPACITY_PLUS", self.scope, site), evidence)
                self._channel("CAPACITY_PLUS", site, field(v, 36, 15, 5), "rest", evidence)
            return
        if "CSBK" not in line or "MULTI-BLOCK" in line:
            return
        raw = RAW_CSBK.search(line)
        if not raw:
            # Some SDRTrunk versions suppress MSG on Connect Plus reports.
            # Keep their text as diagnostic, never claim an independently valid CRC.
            if "CON+ NEIGHBORS:" in line or "CON+ VOICE CHANNEL USER" in line:
                kind = "neighbor_without_raw" if "NEIGHBORS:" in line else "voice_without_raw"
                e = self.unverified.setdefault(kind, {**evidence, "kind": kind, "count": 0})
                e["count"] += 1
            return
        h = raw[1]
        frame = bytes.fromhex(h)
        op, fid = frame[0] & 63, frame[1]
        if not (fid == 16 and op in (59, 62) or fid == 6 and op in (1, 3)):
            return
        if not crc_valid(frame) or frame[0] & 64:
            self.excluded["motorola_csbk_crc_or_protection"] += 1
            return
        evidence.update(raw=h, integrity="CRC16")
        cc_match = re.search(r"CC:(\d+)", line)
        cc = int(cc_match[1]) if cc_match else None
        v = int.from_bytes(frame, "big")
        if fid == 16 and op == 59:
            # Neighbor records are only interpreted in the first/single fragment.
            # Rest/site fields are carried in each header, not a traffic LCN.
            site = field(v, 96, 25, 4)
            self._identity(("CAPACITY_PLUS", self.scope, site), evidence, cc)
            self._channel("CAPACITY_PLUS", site, field(v, 96, 19, 5), "rest", evidence)
            segment = field(v, 96, 16, 2)
            count = field(v, 96, 29, 3)
            if segment not in (0, 1) or count > 6:
                self.excluded["capacity_plus_neighbor_fragment"] += 1
                return
            for i in range(count):
                destination = field(v, 96, 32 + i * 8, 4)
                rest = field(v, 96, 36 + i * 8, 4)
                self._neighbor("CAPACITY_PLUS", site, destination, rest if rest else None, evidence)
        elif fid == 16 and op == 62:
            # Source site comes from repeated SLC / Neighbor identities, after
            # reading the whole file. No site or network is guessed from CC.
            self._channel("CAPACITY_PLUS", None, field(v, 96, 19, 5), "rest", evidence)
            # Site Status uses SegmentIndicator (2=first, 3=single),
            # unlike the LCSS encoding (0/1) in Capacity Plus Neighbors.
            if field(v, 96, 16, 2) in (2, 3):
                # First voice bitmap, slots 1..8. High bitmap is variable length
                # and continuation-dependent: leave it out until reassembled.
                for i in range(8):
                    if field(v, 96, 24 + i, 1):
                        self._channel("CAPACITY_PLUS", None, i + 1, "traffic", evidence)
        elif op == 1:
            for destination in frame[2:8]:
                self._neighbor("CONNECT_PLUS", None, destination, None, evidence)
        elif op == 3:
            self._channel("CONNECT_PLUS", None, field(v, 96, 64, 5) - 1, "traffic", evidence)

    def finish(self):
        if not self.identities:
            return None
        ident, count = self.identities.most_common(1)[0]
        if count < 3 or count / sum(self.identities.values()) < .9:
            self.excluded["motorola_ambiguous_source_identity"] += 1
            return None
        family, net, site = ident
        cc = collections.Counter({c: n for (i, c), n in self.cc.items() if i == ident})
        return {"identity": ident, "frequency_hz": self.frequency_hz, "count": count,
                "file": self.name, "cc": cc.most_common(1)[0][0] if cc else None,
                "evidence": self.identity_evidence[ident],
                "neighbors": [{**e, "source": site} for e in self.neighbors.values()
                              if e["family"] == family and e["source"] in (None, site)],
                "channels": [{**e, "site": site} for e in self.channels.values()
                             if e["family"] == family and e["site"] in (None, site)]}


def build_networks(observations, maps, mhz):
    results = []
    for family, net in sorted({o["identity"][:2] for o in observations}):
        obs = [o for o in observations if o["identity"][:2] == (family, net)]
        key = f"{family}:{net}"
        nb = [e for o in obs for e in o["neighbors"]]
        sites = sorted({o["identity"][2] for o in obs} | {e["destination"] for e in nb})
        warnings = ["LCN e LSN sono locali al sito: LCN = (LSN + 1) // 2; TS = ((LSN - 1) % 2) + 1. Nessun piano lineare Tier III viene applicato.",
                    "[R] indica frequenza di cattura e identità ricevuta, non conferma che il rest channel annunciato sia sulla stessa frequenza. I rest channel possono cambiare."]
        if family == "CAPACITY_PLUS":
            warnings.append("Capacity Plus non fornisce qui un NET Tier III. I file restano separati, salvo raggruppamento esplicito scelto dall'utente; il gruppo non prova l'appartenenza alla stessa rete.")
            warnings.append("Site Status: estratti rest channel e bitmap voce iniziale LSN 1–8; continuazioni, bitmap alte e grant dati non vengono ricostruiti.")
        else:
            warnings.append("Connect Plus richiede SLC CONTROL CHANNEL ripetuti con CRC8 valido. Neighbor e Voice User privi di MSG grezzo restano diagnostica nelle evidenze.")
        nodes = []
        for site in sites:
            local = [o for o in obs if o["identity"][2] == site]
            frequencies = sorted({o["frequency_hz"] for o in local if o["frequency_hz"]})
            hz = frequencies[0] if len(frequencies) == 1 else None
            nodes.append({"site": site, "channel": None, "channel_status": "unknown", "freq_hz": hz,
                          "freq_mhz": mhz(hz), "tag": "R" if hz else "U", "received_frequencies": frequencies,
                          "cc": next((o["cc"] for o in local if o["cc"] is not None), None), "aloha_crc_valid": 0,
                          "identity_crc_valid": sum(o["count"] for o in local),
                          "identity_evidence": [o["evidence"] for o in local][:4],
                          "brand": "MOTOTRBO " + ("Capacity Plus" if family == "CAPACITY_PLUS" else "Connect Plus"),
                          "channel_type": "Rest/Traffic (frequenza di cattura)" if family == "CAPACITY_PLUS" else "Control",
                          "announced_by": sorted({e["source"] for e in nb if e["destination"] == site}),
                          "outgoing": sorted({e["destination"] for e in nb if e["source"] == site}), "received": bool(local)})
            if len(frequencies) > 1:
                warnings.append(f"Site {site}: più frequenze ricevute, elencate nelle evidenze; nessun controllo unico viene scelto.")
        edges = []
        index = {n["site"]: n for n in nodes}
        for source, target in sorted({(e["source"], e["destination"]) for e in nb}):
            entries = [e for e in nb if (e["source"], e["destination"]) == (source, target)]
            lsns = sorted({e["lsn"] for e in entries if e["lsn"]})
            lcns = sorted({slot(s)[0] for s in lsns})
            channel = lcns[0] if len(lcns) == 1 else None
            hz = maps.get((key, target, channel)) if channel else None
            tag = "P" if hz else "U"
            if family == "CONNECT_PLUS" and index[target]["tag"] == "R":
                # This family's identity was specifically a Control Channel SLC.
                # It proves a received control frequency, still no control LCN.
                hz, tag = index[target]["freq_hz"], "R"
            edges.append({"source": source, "destination": target, "count": sum(e["count"] for e in entries),
                          "channel": channel, "lsns": lsns, "freq_mhz": mhz(hz), "tag": tag,
                          "native_channels": lcns, "p2": [], "evidence": [e["evidence"] for e in entries][:4]})
        channel_rows = {}
        for o in obs:
            for e in o["channels"]:
                ch, ts = slot(e["lsn"])
                hz = maps.get((key, e["site"], ch))
                ident = e["site"], e["lsn"], e["role"]
                row = channel_rows.setdefault(ident, {"site": e["site"], "channel": ch, "lsn": e["lsn"], "timeslot": ts,
                        "role": e["role"], "count": 0, "freq_mhz": mhz(hz), "tag": "P" if hz else "U",
                        "status": "motorola_signalling_frequency_not_correlated", "evidence": e["evidence"]})
                row["count"] += e["count"]
        rows = [channel_rows[k] for k in sorted(channel_rows)]
        results.append({"key": key, "model": family, "network": net,
                        "brand": nodes[0]["brand"], "protocol": family,
                        "profile": "motorola-site-local", "nodes": nodes, "edges": edges,
                        "traffic": [r for r in rows if r["role"] == "traffic"], "channels": rows,
                        "plan": None, "warnings": warnings})
    return results
