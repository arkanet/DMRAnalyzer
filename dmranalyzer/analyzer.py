"""Streaming log reader. Received frequencies and inferred channel numbers stay separate."""

from __future__ import annotations

import binascii
import collections
from contextlib import contextmanager
import csv
from decimal import Decimal, InvalidOperation
from fractions import Fraction
import hashlib
import pathlib
import re
import zipfile

from . import __version__
from .mototrbo import FileCollector, build_networks, capmax_updates
from . import census, tetra
from .recognition import FileEvidence, dominant as dominant_value, tier2_network, correlate_identifiers
from .errors import AnalysisError

MAX_UPLOAD = 128 * 1024 * 1024
MAX_UNPACKED = 512 * 1024 * 1024
MAX_MEMBER = 256 * 1024 * 1024
MAX_LINE = 256 * 1024
MAX_MEMBERS = 1000
MODELS = ("TINY", "SMALL", "LARGE", "HUGE")
SITE_BITS = (3, 5, 8, 10)
STEPS = (5000, 6250, 10000, 12500, 15000, 20000, 25000, 30000)
RAW = re.compile(r"(?:MSG:| )([0-9A-F]{24})$")
STAMP = re.compile(r"^\d{8} \d{6},(PASSED|FAILED),")
FREQUENCY = re.compile(r"(?:^|_)(\d{6,10})_Hz(?:_|\.)", re.I)


def crc_valid(frame: bytes) -> bool:
    return len(frame) == 12 and (binascii.crc_hqx(frame[:10], 0) ^ 0x5A5A) == int.from_bytes(frame[10:], "big")


def identity(value: int, with_par: bool = True) -> tuple[str, int, int]:
    code = value >> 2 if with_par else value
    model = (code >> 12) & 3
    bits = SITE_BITS[model]
    return MODELS[model], (code & 4095) >> bits, code & ((1 << bits) - 1)


def bits(frame: bytes, start: int, length: int) -> int:
    return (int.from_bytes(frame, "big") >> (96 - start - length)) & ((1 << length) - 1)


def mhz(hz: int | None) -> str:
    return f"{hz / 1_000_000:.5f}" if hz is not None else "non determinata"


def frequency_from_name(name: str) -> int | None:
    match = FREQUENCY.search(pathlib.PurePosixPath(name).name)
    return int(match[1]) if match else None


def fit_plan(anchors: list[tuple[int, int]]) -> dict | None:
    """Accept only an exact, positive, standard-spacing fit with distinct anchors."""
    anchors = sorted(set(anchors))
    if len(anchors) < 2 or len({k for k, _ in anchors}) < 2:
        return None
    first = anchors[0]
    second = next(a for a in anchors if a[0] != first[0])
    step = Fraction(second[1] - first[1], second[0] - first[0])
    if step.denominator != 1 or int(step) not in STEPS:
        return None
    step = int(step)
    intercept = first[1] - first[0] * step
    if any(intercept + k * step != hz for k, hz in anchors):
        return None
    return {"first_lcn": first[0], "base_hz": first[1], "step_hz": step,
            "anchor_count": len(anchors), "origin": "inferred", "confidence": "candidate"}


def plan_frequency(plan: dict | None, channel: int | None) -> int | None:
    if plan is None or channel is None:
        return None
    hz = plan["base_hz"] + (channel - plan["first_lcn"]) * plan["step_hz"]
    return hz if 0 < hz <= 2_000_000_000 else None


def validate_options(options: dict | None) -> dict:
    options = census.validate(dict(options or {}))
    if options.get("profile", "auto") not in ("auto", "standard", "hytera"):
        raise AnalysisError("Profilo non riconosciuto.")
    group = options.get("capacity_plus_group")
    if group and (not isinstance(group, str) or not re.fullmatch(r"[A-Z0-9_-]{1,32}", group)):
        raise AnalysisError("Gruppo Capacity Plus: usa 1–32 lettere maiuscole, numeri, trattini o underscore.")
    entries = options.get("channel_map", [])
    if not isinstance(entries, list) or len(entries) > 4096:
        raise AnalysisError("Mappa canali non valida: massimo 4096 voci.")
    mapping = {}
    for row in entries:
        try:
            key, site, channel = row["network"], int(row["site"]), int(row["channel"])
            hz = Decimal(str(row["frequency_mhz"])) * 1_000_000
            if (not isinstance(key, str) or not re.fullmatch(r"(?:CAPACITY_PLUS|CONNECT_PLUS|TINY|SMALL|LARGE|HUGE):[A-Z0-9_-]{1,32}", key)
                    or not 0 <= site <= (1023 if key.startswith(("TINY:","SMALL:","LARGE:","HUGE:")) else 255) or not 1 <= channel <= (4094 if key.startswith(("TINY:","SMALL:","LARGE:","HUGE:")) else 15 if key.startswith("CONNECT_PLUS:") else 8)
                    or hz != hz.to_integral_value() or not 1_000_000 <= hz <= 2_000_000_000):
                raise ValueError()
            ident = key, site, channel
            if ident in mapping and mapping[ident] != int(hz):
                raise ValueError()
            mapping[ident] = int(hz)
        except (KeyError, ValueError, TypeError, InvalidOperation, OverflowError):
            raise AnalysisError("Mappa canali non valida o in conflitto: rete; sito; LCN (1–4094 Tier III, 1–8 Capacity Plus, 1–15 Connect Plus); RX MHz.") from None
    options["channel_frequencies"] = mapping
    if options.get("frequency_mhz") not in (None, ""):
        try:
            hz = Decimal(str(options["frequency_mhz"])) * 1_000_000
            if hz != hz.to_integral_value() or not 1_000_000 <= hz <= 2_000_000_000:
                raise ValueError()
            options["frequency_hz"] = int(hz)
        except (ValueError, InvalidOperation, OverflowError):
            raise AnalysisError("Frequenza del log non valida.") from None
    plan = options.get("plan")
    if plan:
        try:
            first = int(plan["first_lcn"])
            base = Decimal(str(plan["base_mhz"])) * 1_000_000
            step = Decimal(str(plan["step_khz"])) * 1000
            if not (0 <= first <= 4094 and base == base.to_integral_value() and 1_000_000 <= base <= 2_000_000_000 and step in STEPS):
                raise ValueError()
            options["plan"] = {"first_lcn": first, "base_hz": int(base), "step_hz": int(step),
                               "origin": "user", "confidence": "candidate", "anchor_count": 0}
        except (KeyError, ValueError, TypeError, InvalidOperation, OverflowError):
            raise AnalysisError("Piano manuale non valido: controlla primo LCN, frequenza base e passo.") from None
    return options


@contextmanager
def input_members(path: pathlib.Path, upload_name: str):
    """No archive entry is ever extracted onto the filesystem."""
    if zipfile.is_zipfile(path):
        with zipfile.ZipFile(path) as archive:
            members = [m for m in archive.infolist() if not m.is_dir() and
                       pathlib.PurePosixPath(m.filename).suffix.lower() in (".log", ".txt") and
                       not m.filename.startswith("__MACOSX/")]
            if not members:
                raise AnalysisError("Lo ZIP non contiene file .log o .txt.")
            if len(members) > MAX_MEMBERS or sum(m.file_size for m in members) > MAX_UNPACKED:
                raise AnalysisError("Archivio troppo grande: massimo 1000 log e 512 MiB non compressi.")
            if any(m.file_size > MAX_MEMBER or m.flag_bits & 1 for m in members):
                raise AnalysisError("Log oltre 256 MiB o archivio cifrato: suddividi i file o rimuovi la password.")
            yield [(m.filename, m.file_size, lambda m=m: archive.open(m)) for m in members]
    else:
        if pathlib.Path(upload_name).suffix.lower() not in (".log", ".txt"):
            raise AnalysisError("Seleziona uno ZIP oppure un log SDRTrunk .log/.txt.")
        if path.stat().st_size > MAX_MEMBER:
            raise AnalysisError("Il log supera 256 MiB.")
        yield [(upload_name, path.stat().st_size, lambda: path.open("rb"))]


def _lines(stream):
    while True:
        raw = stream.readline(MAX_LINE + 1)
        if not raw:
            break
        if len(raw) > MAX_LINE:
            raise AnalysisError("Una riga supera 256 KiB: il file non sembra un log SDRTrunk valido.")
        yield raw.decode("utf-8-sig", errors="replace").rstrip("\r\n")


def analyze(path: pathlib.Path | str, options: dict | None = None, upload_name: str | None = None) -> dict:
    path = pathlib.Path(path)
    upload_name = upload_name or path.name
    options = validate_options(options)
    inventories, observed, neighbors, standard_grants, motorola_observed = [], [], [], [], []
    motorola_unverified = []
    census_files, census_contexts = [], {}
    extra_files, extra_results = [], []
    tetra_files = []
    excluded = collections.Counter()
    excluded_examples, protected, grant_checks = [], {}, collections.Counter()
    expected_bytes = 0
    with input_members(path, upload_name) as members:
        for name, size, opener in members:
            expected_bytes += size
            inv = {"name": name, "bytes": size, "frequency_hz": frequency_from_name(name) or options.get("frequency_hz"),
                   "messages": 0, "passed": 0, "failed": 0, "sync_loss": 0, "first": None, "last": None,
                   "neighbor_crc_valid": 0, "neighbor_crc_bad": 0, "kind": "decoded"}
            identities = collections.Counter()
            brands = collections.defaultdict(collections.Counter)
            cc_counts = collections.defaultdict(collections.Counter)
            access_counts = collections.defaultdict(collections.Counter)
            aloha_fids = collections.defaultdict(collections.Counter)
            nb_local, grants_local = {}, {}
            capmax_modes = collections.Counter()
            motorola = FileCollector(name, inv["frequency_hz"], options.get("capacity_plus_group"))
            identifiers = census.FileCensus(name, inv["frequency_hz"])
            census_files.append(identifiers)
            tetra_file = tetra.FileCollector(name, inv["frequency_hz"])
            tetra_files.append(tetra_file)
            extra = FileEvidence(name, inv["frequency_hz"])
            extra_files.append(extra)
            with opener() as stream:
                iterator = iter(_lines(stream))
                first_line = next(iterator, "")
                if first_line.startswith("TIMESTAMP,"):
                    inv["kind"] = "events"
                    # Event addresses are inventory, never proof of topology or CRC.
                    reader = csv.DictReader(_prepend(first_line, iterator))
                    event_types, ids = collections.Counter(), set()
                    for row in reader:
                        if len(ids) >= 500_000:
                            raise AnalysisError("Troppi eventi nel CSV: suddividi la cattura.")
                        event_types[row.get("EVENT", "Unknown")] += 1
                        if row.get("EVENT_ID"):
                            ids.add(row["EVENT_ID"])
                        if not tetra_file.event(row, reader.line_num):
                            identifiers.event(row, reader.line_num)
                    inv.update(event_rows=sum(event_types.values()), event_types=dict(event_types), unique_event_ids=len(ids))
                    if tetra_file.has_tetra:
                        inv["protocol"] = "TETRA"
                    inventories.append(inv)
                    continue
                for line_no, line in enumerate(_prepend(first_line, iterator), 1):
                    stamp = STAMP.match(line)
                    if not stamp:
                        continue
                    inv["messages"] += 1
                    inv[stamp[1].lower()] += 1
                    inv["first"] = inv["first"] or line[:15]
                    inv["last"] = line[:15]
                    if "SYNC LOSS" in line:
                        inv["sync_loss"] += 1
                        tetra_file.feed(line, line_no, stamp[1])
                        continue
                    if tetra_file.feed(line, line_no, stamp[1]):
                        continue
                    extra.feed(line, line_no, stamp[1], crc_valid)
                    motorola.feed(line, line_no, stamp[1], crc_valid)
                    identifiers.decoded(line, line_no, stamp[1], crc_valid)
                    if not any(t in line for t in ("ALOHA", "NEIGHBOR", "ANNOUNCEMENT", "CSBK", "CHANNEL GRANT")):
                        continue
                    # A continuation is not an independent single-block CSBK. Even when
                    # its bytes happen to match a known word, don't silently repair the
                    # decoder's container type or apply the single-block CRC mask.
                    if "MULTI-BLOCK" in line:
                        excluded["mbc_not_assembled"] += 1
                        continue
                    if any(t in line for t in ("FLC ", "UDT HEADER", "DATA HEADER", "ENCRYPTION HEADER")):
                        continue
                    match = RAW.search(line)
                    if not match:
                        # SDRTrunk omits MSG for some private-data grants. Keep
                        # their rendered LCN as a candidate, never as CRC proof.
                        grant = re.search(r'\b(?:TALKGROUP|PRIVATE|BROADCAST TALKGROUP|DUPLEX PRIVATE) (?:VOICE|DATA) CHANNEL GRANT\b.*?\bLCN:(\d+)\s+CHANID:(\d+)', line)
                        if grant and stamp[1] == 'PASSED' and not re.search(r'CRC[- ]ERROR|PROTECTED', line, re.I):
                            channel, chanid = int(grant[1]), int(grant[2])
                            if 0 < channel < 4095 and chanid - 2*channel in (1, 2):
                                ev = {'file':name,'line':line_no,'timestamp':line[:15],
                                      'decoder_status':stamp[1],'integrity':'logger_no_raw_crc_not_checked'}
                                e = grants_local.setdefault((channel, 'logger_grant'), {'channel':channel,'kind':'logger_grant',
                                    'count':0,'timeslots':[],'example':ev})
                                e['timeslots'] = sorted(set(e['timeslots']) | {chanid-2*channel})
                                e['count'] += 1
                        continue
                    h = match[1]
                    frame = bytes.fromhex(h)
                    valid = crc_valid(frame)
                    opcode, fid = frame[0] & 63, frame[1]
                    pf = bool(frame[0] & 64)
                    evidence = {"file": name, "line": line_no, "timestamp": line[:15], "raw": h,
                                "decoder_status": stamp[1]}
                    if re.search(r"CHANNEL GRANT(?=\s|$)", line):
                        grant_checks[("valid" if valid else "bad", stamp[1])] += 1
                    if opcode == 40 and fid in (0, 8, 104) and frame[2] >> 3 == 6:
                        if not valid or pf:
                            inv["neighbor_crc_bad"] += 1
                            excluded["neighbor_crc_or_protection"] += 1
                            if len(excluded_examples) < 30:
                                excluded_examples.append({**evidence, "reason": "neighbor_crc_or_protection"})
                            continue
                        src = identity(int.from_bytes(frame[5:7], "big"))
                        dst = identity(bits(frame, 21, 14), False)
                        p2 = int.from_bytes(frame[7:10], "big")
                        key = (src, dst, p2, fid)
                        entry = nb_local.setdefault(key, {"src": src, "dst": dst, "native": p2 & 4095,
                                "hytera_index": (p2 >> 11) & 4095, "p2": f"{p2:06X}", "fid": fid,
                                "count": 0, "example": evidence})
                        entry["count"] += 1
                        inv["neighbor_crc_valid"] += 1
                    elif opcode == 25 and fid in (0, 8, 16, 104) and valid and not pf and "ALOHA" in line:
                        ident = identity(int.from_bytes(frame[5:7], "big"))
                        identities[ident] += 1
                        access_counts[ident][(int.from_bytes(frame[5:7], "big") & 3, bits(frame,35,1))] += 1
                        aloha_fids[ident][fid] += 1
                        brands[ident]["Hytera Tier III Trunking" if fid in (8, 104) else
                                      "Capacity Max Tier III Trunking" if fid == 16 else "Tier III Trunking"] += 1
                        cc = re.search(r"CC:(\d+)", line)
                        if cc:
                            cc_counts[ident][int(cc[1])] += 1
                    elif fid == 16 and opcode in (33, 34):
                        if not valid or pf:
                            excluded["capacity_max_update_crc_or_protection"] += 1
                            continue
                        mode = "Open System" if opcode == 33 else "Advantage"
                        capmax_modes[mode] += 1
                        for channel, timeslots, mode in capmax_updates(frame):
                            kind = "capacity_max_" + ("open" if opcode == 33 else "advantage") + "_update"
                            entry = grants_local.setdefault((channel, kind), {"channel": channel, "count": 0,
                                    "kind": kind, "timeslots": timeslots, "example": evidence})
                            entry["timeslots"] = sorted(set(entry["timeslots"]) | set(timeslots))
                            entry["count"] += 1
                    elif valid and 48 <= opcode <= 56:
                        if pf or fid != 0:
                            key = (inv["frequency_hz"], h)
                            entry = protected.setdefault(key, {**evidence, "frequency_hz": inv["frequency_hz"], "opcode": opcode,
                                        "fid": fid, "pf": int(pf), "field12_not_a_verified_lcn": bits(frame, 16, 12), "count": 0})
                            entry["count"] += 1
                        else:
                            channel = bits(frame, 16, 12)
                            if channel in (0, 4095):
                                excluded["grant_null_or_absolute_requires_continuation"] += 1
                                continue
                            entry = grants_local.setdefault((channel, "standard_grant"), {"channel": channel, "kind": "standard_grant", "count": 0, "example": evidence})
                            entry["count"] += 1
            inventories.append(inv)
            if tetra_file.has_tetra:
                inv["protocol"] = "TETRA"
            motorola_result = motorola.finish()
            excluded.update(motorola.excluded)
            motorola_unverified.extend(motorola.unverified.values())
            if motorola_result:
                motorola_observed.append(motorola_result)
                family, number, site = motorola_result["identity"]
                census_contexts[name] = (f"{family}:{number}", site)
            additional = extra.finish()
            if additional:
                ident = additional["identity"]
                aloha_identity = dominant_value(identities)
                if aloha_identity is not None and aloha_identity != ident:
                    excluded['slc_aloha_identity_conflict'] += 1
                    continue
                extra_results.append(additional)
                if aloha_identity is None:
                    fids = additional["ras_fids"]
                    brand = "Capacity Max Tier III Trunking" if fids.get(16) else "Hytera Tier III Trunking" if fids.get(8) or fids.get(104) else "Tier III Trunking"
                    observed.append({"identity": ident, "frequency_hz": inv["frequency_hz"], "brand": brand,
                        "cc": additional["cc"], "aloha_crc_valid": 0, "file": name,
                        "modes": ["Advantage"] if fids.get(16) else [], "access": additional["ras_access"],
                        "aloha_fids": {}, "role": additional["role"], "slc_crc_valid": additional["slc_crc_valid"],
                        "identity_evidence": additional["identity_evidence"], "ras_evidence": additional["ras_evidence"]})
                    census_contexts[name] = (f"{ident[0]}:{ident[1]}", ident[2])
                    # Text Neighbor needs repeated evidence and a received source identity.
                    for entry in extra.neighbors.values():
                        if entry["src"] != ident or entry["dst"][:2] != ident[:2] or entry["count"] < 3:
                            continue
                        rivals = [r["count"] for r in extra.neighbors.values() if r["src"] == ident and r["dst"] == entry["dst"]]
                        if entry["count"] / sum(rivals) >= .9:
                            neighbors.append(entry)
                    destinations = collections.Counter()
                    for (_, dst, kind, _, _), entry in extra.grants.items():
                        destinations[dst, kind] += entry['count']
                    for (src, dst, kind, channel, slot), entry in extra.grants.items():
                        if destinations[dst, kind] >= 3 and additional["ras_evidence"]:
                            identifiers.ingest(src, dst, kind, entry["evidence"], "ras_correlated", lcn=channel, timeslot=slot, weight=entry["count"])
                            entry["census_ingested"] = True
                            g = grants_local.setdefault((channel, "ras_correlated_grant"), {"channel":channel,"kind":"ras_correlated_grant",
                                "count":0,"timeslots":[],"example":entry["evidence"]})
                            g['count'] += entry['count']
                            g['timeslots'] = sorted(set(g['timeslots']) | {slot})
                    for entry in grants_local.values():
                        standard_grants.append({**entry, "source_identity": ident})
                    continue
            total = sum(identities.values())
            if not identities:
                if not motorola_result and not tetra_file.has_tetra:
                    excluded["files_without_confirmed_aloha"] += 1
                continue
            ident, count = identities.most_common(1)[0]
            if count < 3 or count / total < .9:
                excluded["ambiguous_source_identity"] += 1
                continue
            brand_counts = brands[ident]
            brand = next((b for b in ("Hytera Tier III Trunking", "Capacity Max Tier III Trunking") if brand_counts[b] >= 3), "Tier III Trunking")
            if sum(capmax_modes.values()) >= 3 and not brand.startswith("Hytera"):
                brand = "Capacity Max Tier III Trunking"
            obs = {"identity": ident, "frequency_hz": inv["frequency_hz"], "brand": brand,
                   "cc": cc_counts[ident].most_common(1)[0][0] if cc_counts[ident] else None,
                   "aloha_crc_valid": count, "file": name, "modes": sorted(capmax_modes),
                   "access": [{"par": p, "registration_required": bool(r), "count": c} for (p,r),c in sorted(access_counts[ident].items())],
                   "aloha_fids": dict(aloha_fids[ident]), "role": "control"}
            observed.append(obs)
            census_contexts[name] = (f"{ident[0]}:{ident[1]}", ident[2])
            for entry in nb_local.values():
                if entry["src"] != ident or entry["src"][:2] != entry["dst"][:2]:
                    excluded["neighbor_identity_mismatch"] += entry["count"]
                    continue
                neighbors.append(entry)
            for entry in grants_local.values():
                standard_grants.append({**entry, "source_identity": ident})

    tetra_networks, tetra_diagnostics = tetra.build_networks(tetra_files)
    if not tetra_networks and not observed and not motorola_observed and not any(f.entries for f in census_files) and not any(f.dmr >= 3 for f in extra_files):
        raise AnalysisError("Nessun controllo o sito identificato con almeno 3 messaggi coerenti e CRC valido (ALOHA Tier III, SLC Connect Plus/Capacity Plus o Neighbor Capacity Plus). Per DMR carica decoded_messages con MSG grezzi; per TETRA servono SYNC/SYSINFO ripetuti. I soli call_events non verificano la topologia.")
    networks = []
    group_keys = sorted({o["identity"][:2] for o in observed})
    if options.get("plan") and len(group_keys) + len({o["identity"][:2] for o in motorola_observed}) > 1 and not options.get("plan_network"):
        raise AnalysisError("La cattura contiene più reti: indica a quale rete applicare il piano manuale (es. LARGE:12).")
    for model, net in group_keys:
        key = f"{model}:{net}"
        obs = [o for o in observed if o["identity"][:2] == (model, net)]
        nb = [n for n in neighbors if n["src"][:2] == (model, net)]
        site_ids = sorted({o["identity"][2] for o in obs} | {n["dst"][2] for n in nb})
        dominant = {}
        for site in site_ids:
            frequencies = collections.Counter(o["frequency_hz"] for o in obs if o["identity"][2] == site and o.get("role", "control") == "control" and o["frequency_hz"])
            dominant[site] = frequencies
        native_idx, hytera_idx = {}, {}
        for site in site_ids:
            for field, dest in (("native", native_idx), ("hytera_index", hytera_idx)):
                counts = collections.Counter()
                for n in nb:
                    if n["dst"][2] == site:
                        counts[n[field]] += n["count"]
                if counts:
                    value, amount = counts.most_common(1)[0]
                    if amount / sum(counts.values()) >= .9 and 0 < value < 4095:
                        dest[site] = value
        def anchors(indices):
            return [(indices[s], next(iter(dominant[s]))) for s in site_ids if s in indices and len(dominant[s]) == 1]
        profile = options.get("profile", "auto")
        is_hytera = any(o["brand"].startswith("Hytera") for o in obs)
        hyp_plan = fit_plan(anchors(hytera_idx)) if is_hytera else None
        use_hytera = profile == "hytera" or (profile == "auto" and is_hytera and hyp_plan is not None)
        indices = hytera_idx if use_hytera else native_idx
        plan = fit_plan(anchors(indices))
        warnings = []
        if use_hytera:
            warnings.append("Profilo Neighbor Hytera sperimentale: campo P2 spostato, non una specifica del costruttore. LCN* candidati; [R] certifica solo la frequenza e l'identità ricevuta.")
        elif is_hytera:
            warnings.append("Non ci sono abbastanza ancore coerenti per ricostruire il campo Hytera: sono mostrati gli LCN nativi annunciati senza forzare frequenze.")
        if options.get("plan") and options.get("plan_network", key) == key:
            supplied = options["plan"]
            if any(plan_frequency(supplied, k) != hz for k, hz in anchors(indices)):
                warnings.append("Il piano manuale contraddice una frequenza ricevuta: non è stato applicato.")
            else:
                plan = dict(supplied)
        if not plan:
            warnings.append("Piano di frequenza non determinato: servono almeno due ancore con LCN distinti e passo coerente, oppure un piano manuale verificato.")
        if plan and plan["origin"] == "inferred":
            warnings.append(f"Piano inferito da {plan['anchor_count']} ancore: le frequenze non ricevute restano [P]. Il fit esatto non dimostra l'unicità della numerazione LPCN.")
        nodes = []
        for site in site_ids:
            local = [o for o in obs if o["identity"][2] == site]
            known_hz = sorted(dominant[site])
            channel = indices.get(site)
            hz = known_hz[0] if len(known_hz) == 1 else plan_frequency(plan, channel)
            tag = "R" if len(known_hz) == 1 else "P" if hz is not None else "U"
            if len(known_hz) > 1:
                hz, tag = None, "U"
                warnings.append(f"Site {site}: ricevuto su più frequenze; nessun controllo unico viene scelto automaticamente.")
            nodes.append({"site": site, "channel": channel, "channel_status": "candidate" if use_hytera else "announced" if channel is not None else "unknown",
                          "freq_hz": hz, "freq_mhz": mhz(hz), "tag": tag, "received_frequencies": sorted({o["frequency_hz"] for o in local if o["frequency_hz"]}),
                          "control_frequencies": known_hz, "control_received": bool(known_hz),
                          "cc": collections.Counter(o["cc"] for o in local if o["cc"] is not None).most_common(1)[0][0] if any(o["cc"] is not None for o in local) else None,
                          "aloha_crc_valid": sum(o["aloha_crc_valid"] for o in local), "brand": local[0]["brand"] if local else obs[0]["brand"],
                          "announced_by": sorted({n["src"][2] for n in nb if n["dst"][2] == site}), "outgoing": sorted({n["dst"][2] for n in nb if n["src"][2] == site}),
                          "received": bool(local)})
            nodes[-1]["slc_crc_valid"] = sum(o.get("slc_crc_valid", 0) for o in local)
            nodes[-1]["identity_evidence"] = [o["identity_evidence"] for o in local if o.get("identity_evidence")][:4]
            nodes[-1]["ras_evidence"] = [e for o in local for e in o.get("ras_evidence", [])][:4]
            nodes[-1]["access"] = [a for o in local for a in o["access"]]
            fids = collections.Counter()
            for o in local:
                fids.update(o["aloha_fids"])
            nodes[-1]["aloha_fids"] = dict(fids)
        index = {n["site"]: n for n in nodes}
        edges = []
        for source, target in sorted({(n["src"][2], n["dst"][2]) for n in nb}):
            entries = [n for n in nb if n["src"][2] == source and n["dst"][2] == target]
            edges.append({"source": source, "destination": target, "count": sum(e["count"] for e in entries),
                          "channel": index[target]["channel"], "freq_mhz": index[target]["freq_mhz"], "tag": index[target]["tag"],
                          "native_channels": sorted({e["native"] for e in entries}), "p2": sorted({e["p2"] for e in entries}),
                          "crc16_count": sum(e["count"] for e in entries if e.get("integrity") != "logger_repeated"),
                          "integrity": "logger_repeated" if all(e.get("integrity") == "logger_repeated" for e in entries) else "CRC16",
                          "evidence": [e["example"] for e in entries][:4]})
        traffic = []
        for grant in standard_grants:
            if grant["source_identity"][:2] != (model, net):
                continue
            hz = plan_frequency(plan, grant["channel"])
            traffic.append({"site": grant["source_identity"][2], "channel": grant["channel"], "count": grant["count"], "freq_mhz": mhz(hz),
                            "tag": "P" if hz else "U", "status": grant["kind"] + "_frequency_not_received",
                            "role": "traffic", "timeslots": grant.get("timeslots", []), "evidence": grant["example"]})
        networks.append({"key": key, "model": model, "network": net, "brand": next((o["brand"] for o in obs if "Capacity Max" in o["brand"] or "Hytera" in o["brand"]), obs[0]["brand"]), "profile": "hytera-experimental" if use_hytera else "standard",
                         "protocol": "CAPACITY_MAX" if any("Capacity Max" in o["brand"] for o in obs) else "TIER_III",
                         "modes": sorted({m for o in obs for m in o["modes"]}),
                         "nodes": nodes, "edges": edges, "traffic": traffic, "channels": traffic, "plan": plan, "warnings": warnings})
    networks.extend(build_networks(motorola_observed, options["channel_frequencies"], mhz))
    for net in networks:
        if net["model"] in ("CAPACITY_PLUS", "CONNECT_PLUS") and options.get("plan") and options.get("plan_network", net["key"]) == net["key"]:
            net["warnings"].append("Piano lineare ignorato per questa famiglia Motorola: usa una mappa LCN/frequenza specifica per sito.")
    from .correlation import enrich
    enrich(networks, extra_results, options, fit_plan, plan_frequency, mhz)
    occupied = {hz for n in networks for node in n["nodes"] for hz in node["received_frequencies"]}
    local = collections.Counter()
    carrier_contexts = {}
    for f in extra_files:
        if f.hz and f.hz not in occupied and f.dmr >= 3 and f.trunk_markers < 3:
            cc = dominant_value(f.cc)
            if cc is not None:
                local[f.hz, cc] += f.dmr
                carrier_contexts[f.name] = (f'TIER_II:FREQ-{f.hz}-CC-{cc}', 0)
    for (hz, cc), count in sorted(local.items()):
        networks.append(tier2_network(hz, cc, count))
    correlate_identifiers(extra_results, extra_files, census_files, census_contexts)
    census.attach(networks, census_files, census_contexts, options, carrier_contexts)
    networks.extend(tetra_networks)
    if not networks:
        raise AnalysisError("Nessun controllo, sito o portante DMR/TETRA riconoscibile con evidenze sufficienti.")
    with path.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest() if hasattr(hashlib, "file_digest") else _digest(stream)
    return {"schema_version": 3, "version": __version__, "input_name": pathlib.PurePosixPath(upload_name).name,
            "input_sha256": digest, "unpacked_bytes": expected_bytes, "networks": networks, "files": inventories,
            "summary": {**network_counts(networks), "networks": len(networks), "messages": sum(f["messages"] for f in inventories),
                        "sites": sum(len(n["nodes"]) for n in networks), "edges": sum(len(n["edges"]) for n in networks),
                        "neighbor_crc_valid": sum(e.get("crc16_count", e["count"]) for n in networks for e in n["edges"])},
            "excluded": dict(excluded), "excluded_examples": excluded_examples,
            "tetra_diagnostics": tetra_diagnostics,
            "identifier_diagnostics": [{"file": f.name, "ignored": dict(f.ignored)} for f in census_files if f.ignored],
            "grant_crc_checks": [{"crc": k[0], "decoder_status": k[1], "count": v} for k, v in sorted(grant_checks.items())],
            "protected_or_vendor_grants": list(protected.values()), "motorola_unverified": motorola_unverified}


def _prepend(first, iterator):
    yield first
    yield from iterator


def _digest(stream):
    digest = hashlib.sha256()
    for chunk in iter(lambda: stream.read(1024 * 1024), b""):
        digest.update(chunk)
    return digest.hexdigest()


def network_counts(networks):
    tier3 = [n for n in networks if n['model'] in MODELS and not n.get('inventory_only')]
    motorola = [n for n in networks if n['model'] in ('CAPACITY_PLUS', 'CONNECT_PLUS') and not n.get('inventory_only')]
    return {'tetra_networks': sum(n.get('protocol') == 'TETRA' for n in networks),
            'tetra_cells': sum(len(n['nodes']) for n in networks if n.get('protocol') == 'TETRA'),
            'tetra_neighbor_observations': sum(e['count'] for n in networks if n.get('protocol') == 'TETRA' for e in n['edges']),
            'tier3_networks': len(tier3), 'tier3_sites': sum(len(n['nodes']) for n in tier3),
            'motorola_groups': len(motorola), 'motorola_sites': sum(len(n['nodes']) for n in motorola),
            'conventional_carriers': sum(n.get('protocol') == 'TIER_II' for n in networks),
            'inventory_groups': sum(bool(n.get('inventory_only')) for n in networks)}
