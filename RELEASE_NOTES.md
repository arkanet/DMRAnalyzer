# DMRAnalyzer 0.10.0

Tabella completa Tier III in un solo sistema, distinguendo formato editor e RAM
firmware. Preferenze chiamate e piano fisso sempre espliciti nell’export.

- Nuova strategia **Tutti gli LCN in un unico sistema (formato editor)**: oltre
  otto LCN senza subnet, con tutte le righe conservate in YAML e BIN.
- Rimosso il blocco di otto voci da import e fusione. Controllo della capacità
  reale: 256 voci complessive fra base e aggiunte prima del codec, senza troncamenti.
- Avviso separato: il firmware RadioFoundry corrente carica ancora otto mappature
  esplicite. Rapporto e audit elencano le voci oltre la tabella; il formato valido
  non viene descritto come pronto a seguire automaticamente ogni LCN sulla radio.
- Gli otto siti sono una whitelist opzionale, non il totale dei siti della rete.
  Piano e profili restano disponibili per adattarsi al firmware attuale.
- All Call, emergenze, tutti i gruppi e chiamate private sono esportati sempre,
  abilitati di default e modificabili. Non inventano TG, contatti o ID personali.
- Tutti i campi del piano fisso sono scritti esplicitamente, anche con tabella
  completa: base TX, primo LCN, passo, split, verso e blocco apprendimento.
  Senza piano valido la base è vuota/zero e il piano è inattivo. Il blocco
  apprendimento è selezionabile soltanto con piano valido.
- Guida Markdown, anteprima, audit e HTML offline conservano le scelte.
- Test per 12/128 LCN e limiti nominali di 256 voci, overflow globale, fusione BIN/YAML, campi chiamate/piano,
  riferimenti della base e browser. Documentate le fonti RadioFoundry verificate.

Le 256 voci sono un massimo nominale di chiavi. Sistemi, LCN, tag dei canali e
altre impostazioni condividono un settore di 4 KiB (4080 byte utili con header
attuale): il limite in byte può essere raggiunto prima. La verifica del codec
blocca `settings_area_full` anche prima del download senza base, e ricontrolla
lo spazio complessivo durante la fusione.
