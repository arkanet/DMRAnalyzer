# DMRAnalyzer 0.1.0

Prima prerelease dell'analizzatore locale per log SDRTrunk DMR Tier III.

- Pagina di caricamento ZIP/log con avanzamento ed esempio sintetico.
- Identificazione delle reti da ALOHA ripetuti e CRC ricalcolato.
- Grafo diretto, matrice Neighbor e dettaglio dei siti.
- Ricostruzione di piani lineari da ancore ricevute e piano manuale opzionale.
- Profilo Hytera sperimentale con LCN candidati separati dalle frequenze ricevute.
- Export HTML offline, TXT con rientri, CSV siti/Neighbor, evidenze JSON e ZIP.
- Avvio su macOS, Windows e Linux con Python 3.10+, senza dipendenze esterne.

Limiti della prerelease: servono ALOHA grezzi sufficienti; il profilo Hytera non è
una specifica del costruttore. PF=1 e grant vendor non interpretati non vengono
promossi come traffico. Le frequenze TX non sono ricostruite.
