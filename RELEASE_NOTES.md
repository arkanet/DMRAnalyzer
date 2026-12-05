# DMRAnalyzer 0.5.0

Importazione RadioFoundry per Capacity Plus e Connect Plus come DMR convenzionale RX.

- Canali per le portanti selezionate, organizzati in una zona della stessa rete.
- Un TG associato come contatto; più TG raccolti in liste RX collegate ai canali.
- Slot TS1, TS2 o entrambi: ogni slot genera un canale sulla portante.
- Portanti duplicate riunite per sito/frequenza/CC; dati e correzioni conservati.
- Frequenze/CC mancanti segnalati: completare i campi o deselezionare le righe.
- Liste sopra 32 TG e zone sopra 80 canali suddivise senza troncamenti silenziosi.
- Reti Tier III e convenzionali nello stesso YAML, con contatti/liste/zone separati.
- Export RX-only; nessun inseguimento trunking, registrazione o roaming Capacity
  Plus/Connect Plus. Nessuna credenziale, frequenza TX o radio ID proprio inventato.
- Scelte slot e correzioni persistenti in JSON, verifica e rapporto HTML offline.
- Verifiche su TG singoli/multipli, All Call, slot, duplicati, limiti, separazione
  delle reti, browser e importazione/round trip binario con RadioFoundry.
