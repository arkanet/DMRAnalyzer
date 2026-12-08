# DMRAnalyzer 0.11.0

Tutti i controlli salvati nello stesso sistema e reti MOTOTRBO nel catalogo trunk.

- Eliminato il blocco di quattro controlli da export e fusione BIN/YAML. Tabella
  completa come default; nessuna suddivisione obbligatoria. Spazio e whitelist
  continuano a essere verificati.
- Audit separato dei controlli salvati e di quelli cercati dal firmware attuale:
  primi quattro nelle prime otto mappature. La compatibilità editor non viene
  confusa con capacità aggiuntive della radio.
- Capacity Max, Capacity Plus e Connect Plus sono reti trunk nel modello.
  Ruoli editabili anche per MOTOTRBO: rest/riferimento o controllo e traffico.
  LSN, LCN e LPCN conservano la propria numerazione senza conversioni implicite.
- Nuovo Trunk_Networks.json scaricabile e incluso nei pacchetti: nome, identità,
  siti/neighbor, canali selezionati RX/TX/CC, ruoli, TG, liste e contatti distinti.
- Capacity Max mantiene l’export Tier III nativo. RadioFoundry attuale non ha tipi
  trunk Capacity Plus/Connect Plus: restano canali fissi nel codeplug RF, con rete
  trunk completa nel catalogo separato. Non è supporto trunk on-air aggiunto.
- Test sintetici per 5/8/12 controlli, codec e fusione BIN/YAML senza perdite,
  famiglie Motorola, ruoli, identità locali e browser. Nessun log privato nel repo.
