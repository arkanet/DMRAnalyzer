# DMRAnalyzer 0.8.0

Riconoscimento Tier III Hytera/Motorola e portanti DMR convenzionali / Tier II
candidate, correlazione dei canali ed editing prima della fusione RadioFoundry.

- Identità Tier III anche da SLC standard con CRC8 verificato, con distinzione
  controllo/traffico e soglie di ripetizione/dominanza contro identificazioni isolate.
- Motorola RAS: annunci coerenti correlati a identità SLC; CRC16 standard non
  dichiarato valido. TG grezzi RAS e FLC Motorola CAP+ cifrati censiti separatamente.
- Correlazione grant–voce/dati su identità di traffico, sorgente/destinazione e tempo.
- Piano lineare esatto dalle ancore: interpolazione e inversione LCN con origine
  esplicita, conflitti segnalati e dati previsti separati dalle frequenze ricevute.
- Portanti convenzionali candidate per frequenza/CC, senza NET inventati né
  raggruppamenti basati sulla sola coincidenza del TG.
- Editor con nuove righe manuali e piano RX; completamento delle sole RX mancanti,
  TX sempre valorizzata, persistenza offline e metadati delle modifiche nell’export.
- Export Tier III oppure canali DMR convenzionali TS1/TS2 con TG, liste e zone;
  fusione nella base BIN/YAML mantenendo i record esistenti e controllando i limiti.
- TXT/CSV distinguono Neighbor verificati CRC16 e annunci logger correlati.
- Test sintetici per RAS, SLC corrotti, correlazione, Tier II, editing, offline e merge;
  nessun log o codeplug personale incluso nel repository.
