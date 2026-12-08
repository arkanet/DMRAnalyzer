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
