# DMRAnalyzer 0.4.0

Primo export di codeplug RadioFoundry per una o più reti Tier III selezionate.

- Profili indipendenti dal produttore con MODEL/NET, siti, Neighbor, LCN/RX/CC,
  TG, contatti e provenienza; PAR e registrazione dagli ALOHA con CRC valido.
- Un sistema logico per rete, selezione dei siti, liste TG e zone con riferimenti
  separati per rete. All Call locali/personalizzate mantengono il proprio ID.
- YAML qdmr + radioFoundry in SOLO ASCOLTO, JSON selezionati e ZIP con verifica.
- Controlli sui limiti RadioFoundry, LCN in conflitto, CC mancanti e dati provvisori.
  Nessun troncamento o generazione di reti da soli eventi non verificati.
- Key ID voce separati da K/PSN di autenticazione; Radio ID proprio, segreti,
  frequenze TX e RoIP non vengono inventati dai log.
- Controlli con parser/encoder RadioFoundry ufficiali a revisione fissata,
  round trip binario e prove browser/offline.

Formato importabile e compatibilità via radio sono verifiche distinte. Le estensioni
vendor e le mappe sperimentali restano esplicite; non è una prova hardware RF.
Guida: docs/CODEPLUG.md.
