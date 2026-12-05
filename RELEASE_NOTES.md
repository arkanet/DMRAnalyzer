# DMRAnalyzer 0.6.0

Fusione delle reti selezionate con un codeplug base RadioFoundry.

- Caricamento locale di una base BIN nativa o YAML, fino a 32 MiB.
- Riepilogo base/aggiunte/totale per canali, contatti, liste, zone, sistemi, DTMF e APRS.
- BIN unito con immagine, impostazioni, VFO, credenziali e dati preesistenti conservati.
- YAML unito con impostazioni originali e rimappatura dei riferimenti delle sole aggiunte.
- Contatti distinti per rete anche con numeri TG uguali, nomi delle aggiunte rinominati
  in caso di collisione e canali potenzialmente duplicati segnalati senza cancellarli.
- Sistemi già presenti, riferimenti incoerenti e limiti superati bloccano la fusione.
- Download del file unito e ZIP con diagnostica; nessun invio della base al server
  né incorporamento in HTML/JSON del rapporto. Ricaricamento necessario dopo la riapertura.
- Codec RadioFoundry MIT integrato e fissato a una revisione verificata; runtime offline
  ricostruibile, con licenza e attribuzione incluse.
- Test su dati sintetici per conservazione BIN/YAML, credenziali, riferimenti,
  sistemi, limiti, download, ZIP, privacy del rapporto salvato e riapertura offline.
