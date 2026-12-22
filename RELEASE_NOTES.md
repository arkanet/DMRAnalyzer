# DMRAnalyzer 0.14.0

Esportazione Capacity Plus nativa sperimentale, separata dal ripiego convenzionale.

- Target opt-in compatibile con le opzioni dell'editor DM32-nxdn-p25: capPlus,
  LCN fisici 1–8, CC per ripetitore e rest channel dinamico, un solo sito.
- Sistema/canali in sola ricezione; PTT, registrazione, roaming Tier III e gruppi ETSI disabilitati.
- TG 1–255, contatti/TGL e selezione per rete; esclusioni e modifiche tracciate.
- YAML e fusione BIN/YAML con conservazione dei dati e dei flag nativi.
- I contenitori T3 non trasformano Capacity Plus in Tier III: MODEL/NET sono segnaposto inattivi.
- Mantiene fallback RadioFoundry e tutte le funzioni DMR/TETRA precedenti.
- Interoperabilità confrontata con le patch reali dell'editor; test automatici e browser.

Capsule+ main e RadioFoundry standard esaminati non implementano l'opzione dello
screenshot; il formato compatibile proviene da DM32-nxdn-p25. Linked Capacity Plus,
RAS, dati, private ed emergenze non coperti dal target. Nessuna prova hardware.
Fonti e istruzioni: docs/MOTOTRBO.md.

---

# DMRAnalyzer 0.13.1

Corregge i nomi delle memorie TETRA per il formato testo nativo della radio:
accenti Latin-1, glifi e caratteri BMP vengono conservati senza UTF-8 a due byte
non interpretato dal display. Aggiunge verifica byte per byte con M17Forge.
Include generazione e fusione BIN TETRA della 0.13.0.

---

# DMRAnalyzer 0.13.0

Codeplug TETRA nativo per M17Forge, dai dati acquisiti nei log SDRTrunk.

- Selezione multi-rete/cella, nomi, RX e GSSI editabili; filtri e private opzionali.
- Generazione BIN e ZIP per l'editor; fusione append-only con BIN caricato nel browser.
- Conserva memorie esistenti, altre chiavi e tutti i byte esterni al settore KV.
- Verifica 16 slot, 32 gruppi per memoria, nomi nel formato radio, spazio KV e rilettura; nessun troncamento.
- Evidenze, MCC/MNC/LA/CC e Neighbor nel rapporto: il formato memoria non contiene questi vincoli.
- Compatibilità verificata con import/save BIN e codec reali M17Forge, desktop/mobile/offline.
- Nessuna tabella vocale ETSI nel codeplug. YAML TETRA non supportato dall'editor di riferimento.
- Rimangono disponibili esportazione e fusione DMR RadioFoundry.

Dettagli e limiti: docs/TETRA.md.

---

# DMRAnalyzer 0.12.0

Riconoscimento automatico TETRA V+D dai log SDRTrunk, anche in archivi misti DMR/TETRA.

- Ricostruisce reti MCC/MNC, celle LA/portante, Color Code a 6 bit e servizi SYSINFO.
- Ricostruisce Neighbor diretti preservando il CELL locale alla sorgente; mantiene
  distinte celle con frequenze riutilizzate e catture SYNC prive di LA.
- Aggiunge viste interattive, matrice, eventi e censimento ISSI/GSSI/SSI in ALL/per cella.
- Esporta CSV TETRA dedicati, TXT con rientri, profili/evidenze JSON e ZIP/HTML offline.
- Distingue PASSED del logger da CRC ricalcolato e traduzioni frequenza condizionate.
  Esclude indirizzi MAC cifrati dal censimento; non interpreta payload protetti.
- Aggiunge demo sintetica e test di regressione DMR, TETRA e protocolli misti.
- TETRA resta separato dall'esportatore codeplug RadioFoundry DMR.

Riferimenti e limiti del formato: docs/TETRA.md.

---

# DMRAnalyzer 0.11.1

Correzione del catalogo Motorola: LCN di portante, LSN e timeslot restano distinti.

- Conserva tutti gli LSN originali anche quando due slot condividono portante e
  frequenza. Ogni osservazione mantiene ruolo, numerazione e provenienza.
- Distingue LCN modificato da LCN/LSN acquisito e slot del ripiego RF da slot
  osservato. La portante di cattura Capacity Plus è un riferimento, non prova del rest channel.
- Mantiene la rimozione del blocco di quattro controlli e il catalogo trunk per
  Capacity Max, Capacity Plus e Connect Plus introdotti nella 0.11.0.
- Capacity Max usa Tier III nativo; Capacity Plus/Connect Plus conservano il
  catalogo trunk e il ripiego su canali fissi, secondo le capacità RadioFoundry.
