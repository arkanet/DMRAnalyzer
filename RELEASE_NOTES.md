# DMRAnalyzer 0.9.0

Reti Tier III oltre otto mappature esplicite: piano fisso oppure profili equivalenti.

- Adattamento ai limiti selezionabile: automatico, tabella esplicita, piano fisso,
  profili con passaggio manuale. L’interfaccia propone automatico; le vecchie
  chiamate API senza opzione mantengono la tabella esplicita.
- Il piano fisso richiede un piano acquisito/manuale e accettazione dei dati
  provvisori. Controlli, frequenze/TX discordanti e CC non compatibili restano
  espliciti. Base TX, passo, verso e split sono verificati nel codec nativo.
- Whitelist aperta separata e volontaria: lista vuota significa qualsiasi sito
  della stessa MODEL/NET e categoria. La selezione dei siti resta il default.
- Suddivisione senza troncamenti, mantenendo controlli e identità originale,
  una zona di rete e contatti/TGL condivisi. Il passaggio fra profili è manuale:
  non aggiunge roaming o scansione trunk al firmware RadioFoundry.
- La fusione ammette identità equivalenti soltanto nelle nuove aggiunte quando
  autorizzate esplicitamente dal generatore. Un’identità già presente nella base
  resta protetta; il limite dei primi otto slot sistema rimane applicato.
- Selezioni e strategia persistono nell’HTML offline; JSON e guida Markdown
  distinguono righe esplicite da righe coperte dal piano, sempre con RX/TX.
- Test sintetici per piani, eccezioni CC/TX, split duplex, whitelist, profili,
  codec nativo, fusione BIN/YAML e browser. Nessun dato personale nel repository.
