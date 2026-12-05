# DMRAnalyzer 0.4.1

Correzioni dell'interfaccia codeplug e degli elenchi lunghi.

- Color Code rilevato precompilato sul master di ciascun sito.
- Tabella dei canali per rete/sito con campo CC modificabile per singolo LCN.
  I canali senza CC proprio ereditano il master; CC 0 è un valore valido.
- Modifiche indipendenti fra master, LCN, siti e reti, conservate nel YAML,
  nella selezione JSON e nel rapporto di verifica con la relativa provenienza.
- Modifiche e selezioni conservate anche nel rapporto HTML scaricato e nello ZIP.
- Contenitori scrollabili oltre 20 record, intestazioni fisse per le tabelle,
  focus da tastiera e contenuti completi negli export. I filtri ripristinano
  l'altezza libera quando la selezione torna a 20 record o meno.
- Verifiche automatiche su CC ricevuti/manuali, eredità, valore zero, export,
  rilettura RadioFoundry e soglia di scorrimento 20/21.
