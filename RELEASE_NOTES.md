# DMRAnalyzer 0.4.2

Correzioni manuali del codeplug senza perdere i dati acquisiti.

- LCN e RX MHz modificabili su tutte le righe, compresi i dati non determinati.
- Casella di inclusione per ogni riga di controllo e traffico; il master permette
  anche la selezione/deselezione del gruppo del sito.
- PAR rete selezionabile come acquisito oppure 00, 01, 10, 11, distinto dalla
  categoria A/B della radio. PAR 00 non genera un falso codeplug compatibile.
- Chiave di riga stabile: cambiare LCN/RX mantiene associati CC e provenienza.
- Correzioni e selezioni conservate in JSON, verifica e rapporto HTML offline.
- Profili Capacity Plus/Connect Plus modificabili e selezionabili nel JSON;
  rimane esplicita la loro incompatibilità con il target RadioFoundry Tier III.
- Test su correzioni, campi mancanti, righe escluse, maschere PAR, esportazione,
  riapertura offline e importazione/round trip con RadioFoundry.
