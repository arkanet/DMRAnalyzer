"""Portable reports: embedded data, no CDN, no dependency on the local server."""

import csv
import io
import json
import pathlib
import zipfile
from .profiles import make_profiles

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
    sites, neighbors, channels = [], [], []
    tetra_cells, tetra_neighbors, tetra_events = [], [], []
    identifier_rows = {"radio": [], "talkgroup": [], "destination": []}
    lines = ["DMRAnalyzer - struttura delle reti", "Input: " + data["input_name"],
             "SHA256: " + data["input_sha256"], "",
             "DMR [R] = frequenza di cattura e identita da messaggi ripetuti con CRC valido (ALOHA / SLC / Neighbor Cap+).",
             "TETRA [R] = identita SYNC/SYSINFO ripetuta su frequenza ricevuta; PASSED del logger, CRC non ricalcolabile dai blocchi mancanti.",
             "[P] = frequenza prevista dal piano o inserita nella mappa manuale. [U] = frequenza non determinata.",
             "LCN* = ricostruzione candidata da piano/correlazione; [R] NON certifica il valore LPCN.",
             "Archi = annunci diretti Neighbor, non collegamenti fisici o visibilita RF.",
             "I nomi dei file e i call_events non sono una conferma indipendente degli LCN.", ""]
    summary = data.get('summary', {})
    if 'tier3_networks' in summary:
        lines += [f"Reti Tier III: {summary['tier3_networks']} | Siti Tier III: {summary['tier3_sites']} | "
                  f"Gruppi MOTOTRBO: {summary['motorola_groups']} | Portanti locali candidate: {summary['conventional_carriers']} | "
                  f"Inventari senza topologia: {summary['inventory_groups']} | Reti TETRA: {summary.get('tetra_networks',0)} | Celle TETRA: {summary.get('tetra_cells',0)}", ""]
    for net in data["networks"]:
        heading = "Gruppo utente/cattura" if net["model"] == "CAPACITY_PLUS" else "Network"
        lines += [f"{heading} {net['network']} - {net['model']}", "    Chiave: " + net["key"],
                  "    Brand: " + net["brand"], "    Profilo: " + net["profile"]]
        if net.get("modes"):
            lines.append("    Modalita Capacity Max osservate: " + ", ".join(net["modes"]))
        for warning in net["warnings"]:
            lines.append("    Nota: " + warning)
        if net["plan"]:
            p = net["plan"]
            lines.append(f"    Piano: RX Hz = {p['base_hz']} + (LCN - {p['first_lcn']}) * {p['step_hz']}")
        index = {n["site"]: n for n in net["nodes"]}
        for n in net["nodes"]:
            if net.get('protocol') == 'TETRA':
                lines += ['', '    Cella: '+n['site_label'], '        Chiave: '+n['site_key'],
                    f"        MCC:{n['mcc']} MNC:{n['mnc']} LA:{n['la'] if n['la'] is not None else '?'} | Portante:{n['carrier'] if n['carrier'] is not None else '?'} | Freq. {n['freq_mhz']} MHz [{n['tag']}]",
                    f"        Color Code TETRA (6 bit): {n['cc'] if n['cc'] is not None else '?'} | SYNC:{n['sync_count']} SYSINFO:{n['sysinfo_count']}",
                    '        Integrita: '+n['integrity'], '        Servizi: '+(', '.join(n['services']) or 'non acquisiti'),
                    '        Neighbor annunciati:']
                local_edges = [e for e in net['edges'] if e['source'] == n['site']]
                if not local_edges:lines.append('            Non acquisiti')
                for e in local_edges:
                    dst=index[e['destination']]; ev=e['evidence'][0]
                    lines.append(f"            Neighbor: MCC:{dst['mcc']} MNC:{dst['mnc']} LA:{dst['la']} Portante:{dst['carrier']} Freq. {e['freq_mhz']} MHz [{e['tag']}] | CELL locale:{'/'.join(map(str,e['local_cell_ids']))} | Osservazioni:{e['count']}")
                    lines.append('                Origine frequenza: '+e['frequency_origin']+' | Evidenza: '+ev['file']+':'+str(ev['line']))
                    tetra_neighbors.append((net['key'],n['site_key'],dst['site_key'],n['la'],dst['mcc'],dst['mnc'],dst['la'],e['carrier'],e['freq_mhz'],e['tag'],','.join(map(str,e['local_cell_ids'])),e['count'],e['frequency_origin'],e['integrity'],ev['file'],ev['line']))
                tetra_cells.append((net['key'],n['site_key'],n['mcc'],n['mnc'],n['la'],n['carrier'],n['freq_mhz'],n['tag'],n['cc'],n['sysinfo_count'],n['sync_count'],','.join(n['services']),n['integrity']))
                continue
            label = "LCN*" if n["channel_status"] == "candidate" else "LCN"
            channel = str(n["channel"]) if n["channel"] is not None else "non determinato"
            lines += ["", f"    Site {n['site']}", f"        {label}: {channel} | Freq. {n['freq_mhz']} MHz [{n['tag']}]",
                      "            Brand: " + n["brand"] + ("" if n["received"] else " (rete; sito solo annunciato)"),
                      "            Channel Type: " + n.get("channel_type", "Control") + ("" if n["received"] else " annunciato"),
                      "            Color Code: " + (str(n["cc"]) if n["cc"] is not None else "non verificato"),
                      f"            {heading}: {net['network']}", f"            Site: {n['site']}", "            Network Model: " + net["model"],
                      "            Neighbor Sites"]
            if n.get("channel_origin"):
                lines.append("            Origine LCN: " + n["channel_origin"])
            if n.get("slc_crc_valid"):
                lines.append("            SLC CRC8 validi: " + str(n["slc_crc_valid"]))
            if n.get("ras_evidence"):
                lines.append("            Annunci RAS correlati: CRC16 standard non verificato")
            if net["model"] == "CAPACITY_PLUS":
                lines.append("            NET radio: non determinato (gruppo non trasmesso in aria)")
            if len(n["received_frequencies"]) > 1:
                lines.append("            Frequenze ricevute MHz: " + ", ".join(mhz_string(h) for h in n["received_frequencies"]))
            local_edges = [e for e in net["edges"] if e["source"] == n["site"]]
            if not local_edges:
                lines.append("                Non acquisiti" if not n["received"] else "                Nessun annuncio valido osservato nella cattura")
            for e in local_edges:
                target = index[e["destination"]]
                target_label = "LCN*" if target["channel_status"] == "candidate" else "LCN"
                rest = " | Rest LSN: " + "/".join(map(str, e["lsns"])) if e.get("lsns") else ""
                lines.append(f"                Neighbor: {heading}:{net['network']} Site:{e['destination']} {net['model']} {target_label}:{e['channel'] if e['channel'] is not None else '?'} Freq. {e['freq_mhz']} MHz [{e['tag']}] | Osservazioni: {e['count']} | Integrità: {e.get('integrity', 'CRC16')}{rest}")
            incoming = ", ".join(map(str, n["announced_by"])) or "nessuno osservato"
            lines.append("            Annunciato da: " + incoming)
            traffic = [t for t in net.get("channels", net["traffic"]) if t["site"] == n["site"]]
            if traffic:
                lines.append("            Canali annunciati (frequenze non correlate alla ricezione):")
                for t in traffic:
                    extra = f" | LSN:{t['lsn']} TS:{t['timeslot']}" if "lsn" in t else ""
                    lines.append(f"                LCN:{t['channel']} Freq. {t['freq_mhz']} MHz [{t['tag']}] | {t.get('role', 'traffic')} | messaggi: {t['count']}{extra}")
            else:
                lines.append("            Traffico: nessun canale confermato da correlazione grant/RF")
            sites.append((net["key"], n["site"], n["channel"] if n["channel"] is not None else "", n["channel_status"], n["freq_mhz"], n["tag"],
                          n["cc"] if n["cc"] is not None else "", ",".join(map(str, n["announced_by"])), ",".join(map(str, n["outgoing"]))))
        for e in ([] if net.get("protocol") == "TETRA" else net["edges"]):
            evidence = e["evidence"][0]
            neighbors.append((net["key"], e["source"], e["destination"], e["channel"] if e["channel"] is not None else "", e["freq_mhz"], e["tag"], e.get("crc16_count", e["count"]),
                              "/".join(map(str, e["native_channels"])), "/".join(e["p2"]), evidence.get("file", ""), evidence.get("line", ""), evidence.get("raw", ""),
                              "/".join(map(str, e.get("lsns", []))), e["count"], e.get("integrity", "CRC16")))
        for t in net.get("channels", net["traffic"]):
            evidence = t.get("evidence") or {}
            evidence = evidence.get("grant", evidence)
            channels.append((net["key"], t["site"], t["channel"], t.get("lsn", ""),
                             t.get("timeslot", "/".join(map(str, t.get("timeslots", [])))), t.get("role", "traffic"),
                             t["freq_mhz"], t["tag"], t["count"], t["status"], evidence.get("file", ""), evidence.get("line", ""), evidence.get("raw", "")))
        if net.get('protocol') == 'TETRA':
            lines += ['', '    EVENTI LOGGER (righe, non chiamate distinte)']
            for kind, amount in sorted(net['tetra']['event_types'].items()):
                lines.append(f'        {kind}: {amount}')
                tetra_events.append((net['key'],kind,amount,'logger_event_unverified'))
            lines.append('    Eventi distinti per file: '+str(net['tetra']['unique_events_per_file']))
        census = net.get("census", {})
        lines += ["", "    IDENTIFICATIVI - ALL (un identificativo per rete)"]
        for warning in census.get("warnings", []):
            lines.append("        Nota: " + warning)
        views = [("ALL", census.get("all", [])), *[(index.get(int(s),{}).get("site_label", "Site "+s) if net.get("protocol")=="TETRA" and s.isdigit() else "Site " + s if s != "unknown" else "Site non attribuito", records) for s, records in census.get("by_site", {}).items()]]
        for scope, records in views:
            if scope != "ALL":
                lines += ["", "    IDENTIFICATIVI - " + scope]
            for r in records:
                site_names = ",".join("?" if s is None else index.get(s,{}).get("site_label",str(s)) if net.get("protocol")=="TETRA" else str(s) for s in r["sites"])
                peers = ",".join(f"{p['kind']}:{p['id']}" for p in r["peers"])
                evidence = r["evidence"][0]
                lines.append(f"        {r['kind']} ID:{r['id']} ({r['hex']}) | {r['classification']} {r['label']} | siti:{site_names} | osservazioni:{r['observations']} | eventi/file:{r['event_records']}")
                identifier_rows[r["kind"]].append((net["key"], scope, r["id"], r["hex"], r["classification"], r["label"],
                    r["classification_source"], site_names, r["observations"], r["event_records"], r["first_seen"] or "", r["last_seen"] or "",
                    ",".join(r["roles"]), ",".join(map(str, r["lcns"])), ",".join(map(str, r["timeslots"])),
                    ",".join(mhz_string(h) for h in r["frequencies_hz"]), peers,
                    ",".join(f"{k}:{v}" for k,v in sorted(r["sources"].items())), ",".join(r["attribution"]),
                    evidence["file"], evidence["line"]))
    lines += ["", "INTEGRITA E LIMITI", "Messaggi decodificati: " + str(data["summary"]["messages"]),
              "Neighbor con CRC ricalcolato valido e identita sorgente coerente: " + str(data["summary"]["neighbor_crc_valid"]),
              "Blocchi grant protetti o vendor non interpretati: " + str(sum(x["count"] for x in data["protected_or_vendor_grants"])),
              "Un CRC a 16 bit non esclude ogni falso positivo. Si richiedono anche ripetizione, identita sorgente e coerenza delle ancore.",
              "Le frequenze TX non vengono dedotte. Un fit lineare non prova la semantica dei bit di un'estensione vendor.",
              "I payload di SMS/GPS/alias non vengono usati per attribuire proprietari, siti o posizioni geografiche.",
              "Le percentuali FAILED sono quote di righe di log, non BER o misure di copertura.",
              "PF=1: il blocco non viene decodificato come grant ETSI in chiaro; gli eventuali numeri grezzi restano diagnostica.",
              "L'orario riportato e quello del logger. Il Local Time decodificato non viene usato per correggerlo.",
              "Messaggi Motorola privi di MSG grezzo: " + str(sum(e["count"] for e in data.get("motorola_unverified", []))) + " (solo diagnostica, non archi del grafo).",
              "", "FILE ANALIZZATI"]
    for f in data["files"]:
        lines.append(f"{f['name']} | {f['bytes']} byte | {f['messages']} messaggi | {f['failed']} FAILED | {f['first']} - {f['last']}")
    lines += ["", "ESCLUSIONI", json.dumps(data["excluded"], ensure_ascii=False), "", "GRANT CON MSG: VERIFICA CRC", json.dumps(data["grant_crc_checks"], ensure_ascii=False)]
    fields = ("Rete", "Vista", "ID", "Hex", "Classificazione", "Etichetta", "Origine_classificazione", "Siti", "Osservazioni", "Eventi_distinti_per_file",
              "Prima_osservazione", "Ultima_osservazione", "Ruoli", "LCN", "TS", "RX_MHz", "Corrispondenti", "Fonti", "Attribuzione", "File_evidenza", "Riga")
    result = {
        "Rete.txt": "\n".join(lines) + "\n",
        "Siti.csv": csv_text(("Rete", "Site", "LCN", "Stato_LCN", "RX_MHz", "Tag", "CC", "Annunciato_da", "Neighbor_in_uscita"), sites),
        "Neighbor.csv": csv_text(("Rete", "Sorgente", "Neighbor", "LCN", "RX_MHz", "Tag", "CRC_validi", "LCN_nativi", "P2", "File_evidenza", "Riga", "MSG", "Rest_LSN", "Osservazioni", "Integrita"), neighbors),
        "Canali.csv": csv_text(("Rete", "Site", "LCN", "LSN", "TS", "Ruolo", "RX_MHz", "Tag", "Messaggi", "Origine", "File_evidenza", "Riga", "MSG"), channels),
        "Radio_ID.csv": csv_text(fields, identifier_rows["radio"]),
        "Talkgroup.csv": csv_text(fields, identifier_rows["talkgroup"]),
        "Destinazioni.csv": csv_text(fields, identifier_rows["destination"]),
        "Network_Profile.json": json.dumps(make_profiles(data), ensure_ascii=False, indent=2) + "\n",
        "Evidenze.json": json.dumps(data, ensure_ascii=False, indent=2) + "\n",
    }
    if tetra_cells:
        result.update({
            'TETRA_Celle.csv': csv_text(('Rete','Chiave_cella','MCC','MNC','LA','Portante','RX_MHz','Tag','CC_6bit','SYSINFO','SYNC','Servizi','Integrita'),tetra_cells),
            'TETRA_Neighbor.csv': csv_text(('Rete','Sorgente','Destinazione','LA_sorgente','MCC_neighbor','MNC_neighbor','LA_neighbor','Portante','RX_MHz','Tag','CELL_locale_sorgente','Osservazioni','Origine_frequenza','Integrita','File','Riga'),tetra_neighbors),
            'TETRA_Eventi.csv': csv_text(('Rete','Evento','Righe','Integrita'),tetra_events),
        })
    return result


def mhz_string(hz):
    return f"{hz / 1_000_000:.5f}"


def render_report(data):
    template = (WEB / "report.html").read_text(encoding="utf-8")
    payload = json.dumps({"data": data, "files": exports(data)}, ensure_ascii=False).replace("<", "\\u003c").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")
    return template.replace("/*REPORT_DATA*/null", payload).replace("/*REPORT_CSS*/", (WEB / "style.css").read_text(encoding="utf-8")).replace("/*CODEPLUG_JS*/", (WEB / "codeplug.js").read_text(encoding="utf-8")).replace("/*MERGE_JS*/", (WEB / "merge-runtime.js").read_text(encoding="utf-8").replace("</script", "<\\/script")).replace("/*TETRA_CODEPLUG_JS*/", (WEB / "tetra-codeplug.js").read_text(encoding="utf-8")).replace("/*TETRA_UI_JS*/", (WEB / "tetra-ui.js").read_text(encoding="utf-8")).replace("/*REPORT_JS*/", (WEB / "report.js").read_text(encoding="utf-8"))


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
