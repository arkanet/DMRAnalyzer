"""Portable reports: embedded data, no CDN, no dependency on the local server."""

import csv
import io
import json
import pathlib
import zipfile

WEB = pathlib.Path(__file__).parent / "web"


def csv_text(fields, records):
    out = io.StringIO(newline="")
    writer = csv.writer(out, delimiter=";")
    writer.writerow(fields)
    for record in records:
        # Filenames and labels may come from an uploaded archive.
        writer.writerow("'" + str(v) if str(v).lstrip().startswith(("=", "+", "-", "@")) else v for v in record)
    return out.getvalue()


def exports(data):
    sites, neighbors = [], []
    lines = ["DMRAnalyzer - struttura delle reti", "Input: " + data["input_name"],
             "SHA256: " + data["input_sha256"], "",
             "[R] = frequenza ricevuta e controllo identificato con ALOHA ripetuti e CRC valido.",
             "[P] = frequenza prevista dal piano. [U] = frequenza non determinata.",
             "LCN* = ricostruzione sperimentale; [R] NON certifica il valore LPCN.",
             "Archi = annunci diretti Neighbor, non collegamenti fisici o visibilita RF.",
             "I nomi dei file e i call_events non sono una conferma indipendente degli LCN.", ""]
    for net in data["networks"]:
        lines += [f"Network {net['network']} - {net['model']}", "    Brand: " + net["brand"], "    Profilo: " + net["profile"]]
        for warning in net["warnings"]:
            lines.append("    Nota: " + warning)
        if net["plan"]:
            p = net["plan"]
            lines.append(f"    Piano: RX Hz = {p['base_hz']} + (LCN - {p['first_lcn']}) * {p['step_hz']}")
        index = {n["site"]: n for n in net["nodes"]}
        for n in net["nodes"]:
            label = "LCN*" if n["channel_status"] == "candidate" else "LCN"
            channel = str(n["channel"]) if n["channel"] is not None else "non determinato"
            lines += ["", f"    Site {n['site']}", f"        {label}: {channel} | Freq. {n['freq_mhz']} MHz [{n['tag']}]",
                      "            Brand: " + n["brand"] + ("" if n["received"] else " (rete; sito solo annunciato)"),
                      "            Channel Type: Control" + ("" if n["received"] else " annunciato"),
                      "            Color Code: " + (str(n["cc"]) if n["cc"] is not None else "non verificato"),
                      f"            Network: {net['network']}", f"            Site: {n['site']}", "            Network Model: " + net["model"],
                      "            Tier III Neighbor Sites"]
            local_edges = [e for e in net["edges"] if e["source"] == n["site"]]
            if not local_edges:
                lines.append("                Non acquisiti" if not n["received"] else "                Nessun annuncio valido osservato nella cattura")
            for e in local_edges:
                target = index[e["destination"]]
                target_label = "LCN*" if target["channel_status"] == "candidate" else "LCN"
                lines.append(f"                Neighbor: Network:{net['network']} Site:{e['destination']} {net['model']} {target_label}:{e['channel'] if e['channel'] is not None else '?'} Freq. {e['freq_mhz']} MHz [{e['tag']}] | CRC validi: {e['count']}")
            incoming = ", ".join(map(str, n["announced_by"])) or "nessuno osservato"
            lines.append("            Annunciato da: " + incoming)
            traffic = [t for t in net["traffic"] if t["site"] == n["site"]]
            if traffic:
                lines.append("            Canali nei grant standard validi (frequenze non ricevute):")
                for t in traffic:
                    lines.append(f"                LCN:{t['channel']} Freq. {t['freq_mhz']} MHz [{t['tag']}] | grant: {t['count']}")
            else:
                lines.append("            Traffico: nessun canale confermato da correlazione grant/RF")
            sites.append((net["key"], n["site"], n["channel"] if n["channel"] is not None else "", n["channel_status"], n["freq_mhz"], n["tag"],
                          n["cc"] if n["cc"] is not None else "", ",".join(map(str, n["announced_by"])), ",".join(map(str, n["outgoing"]))))
        for e in net["edges"]:
            evidence = e["evidence"][0]
            neighbors.append((net["key"], e["source"], e["destination"], e["channel"] if e["channel"] is not None else "", e["freq_mhz"], e["tag"], e["count"],
                              "/".join(map(str, e["native_channels"])), "/".join(e["p2"]), evidence["file"], evidence["line"], evidence["raw"]))
    lines += ["", "INTEGRITA E LIMITI", "Messaggi decodificati: " + str(data["summary"]["messages"]),
              "Neighbor con CRC ricalcolato valido e identita sorgente coerente: " + str(data["summary"]["neighbor_crc_valid"]),
              "Blocchi grant protetti o vendor non interpretati: " + str(sum(x["count"] for x in data["protected_or_vendor_grants"])),
              "Un CRC a 16 bit non esclude ogni falso positivo. Si richiedono anche ripetizione, identita sorgente e coerenza delle ancore.",
              "Le frequenze TX non vengono dedotte. Un fit lineare non prova la semantica dei bit di un'estensione vendor.",
              "I payload di SMS/GPS/alias non vengono usati per attribuire proprietari, siti o posizioni geografiche.",
              "Le percentuali FAILED sono quote di righe di log, non BER o misure di copertura.",
              "PF=1: il blocco non viene decodificato come grant ETSI in chiaro; gli eventuali numeri grezzi restano diagnostica.",
              "L'orario riportato e quello del logger. Il Local Time decodificato non viene usato per correggerlo.",
              "", "FILE ANALIZZATI"]
    for f in data["files"]:
        lines.append(f"{f['name']} | {f['bytes']} byte | {f['messages']} messaggi | {f['failed']} FAILED | {f['first']} - {f['last']}")
    lines += ["", "ESCLUSIONI", json.dumps(data["excluded"], ensure_ascii=False), "", "GRANT CON MSG: VERIFICA CRC", json.dumps(data["grant_crc_checks"], ensure_ascii=False)]
    return {
        "Rete.txt": "\n".join(lines) + "\n",
        "Siti.csv": csv_text(("Rete", "Site", "LCN", "Stato_LCN", "RX_MHz", "Tag", "CC", "Annunciato_da", "Neighbor_in_uscita"), sites),
        "Neighbor.csv": csv_text(("Rete", "Sorgente", "Neighbor", "LCN", "RX_MHz", "Tag", "CRC_validi", "LCN_nativi", "P2", "File_evidenza", "Riga", "MSG"), neighbors),
        "Evidenze.json": json.dumps(data, ensure_ascii=False, indent=2) + "\n",
    }


def render_report(data):
    template = (WEB / "report.html").read_text(encoding="utf-8")
    payload = json.dumps({"data": data, "files": exports(data)}, ensure_ascii=False).replace("<", "\\u003c").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")
    return template.replace("/*REPORT_DATA*/null", payload).replace("/*REPORT_CSS*/", (WEB / "style.css").read_text(encoding="utf-8")).replace("/*REPORT_JS*/", (WEB / "report.js").read_text(encoding="utf-8"))


def write_bundle(data, destination):
    destination = pathlib.Path(destination)
    destination.mkdir(parents=True, exist_ok=True)
    report = render_report(data)
    (destination / "DMRAnalyzer_Report.html").write_text(report, encoding="utf-8")
    files = exports(data)
    for name, contents in files.items():
        (destination / name).write_text(contents, encoding="utf-8-sig" if name.endswith(".csv") else "utf-8")
    with zipfile.ZipFile(destination / "DMRAnalyzer_Rapporto.zip", "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("DMRAnalyzer_Report.html", report)
        for name, contents in files.items():
            archive.writestr(name, ("\ufeff" if name.endswith(".csv") else "") + contents)
