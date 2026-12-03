# DMRAnalyzer 0.2.0

Supporto MOTOTRBO separato per famiglia, con grafica ed export aggiornati.

- Capacity Max/Tier III: ALOHA Motorola, Neighbor ETSI, aggiornamenti di traffico
  Open System e Advantage; numerazione LPCN e piano Tier III mantenuti separati
  da Capacity Plus/Connect Plus.
- Capacity Plus: identità da SLC/Neighbor ripetuti, rest channel dinamici,
  Neighbor e bitmap voce iniziale LSN 1–8.
- Connect Plus: identità da SLC Control Channel con CRC8, Neighbor e Voice Channel
  User con MSG grezzo; LSN fino a 30 / LCN fino a 15.
- Mappa frequenze per rete, sito e LCN per Capacity Plus/Connect Plus; nessun
  piano lineare o NET inventato. Raggruppamento Capacity Plus solo esplicito.
- Nuovo Canali.csv con LCN, LSN, TS, ruolo ed evidenza. TXT, HTML, JSON, CSV
  Neighbor e ZIP includono i dati Motorola senza cambiare la logica Hytera.
- Seconda demo sintetica MOTOTRBO, test dedicati e verifica browser delle tre famiglie.

Limiti dichiarati: MBC, RAS alternativo, bitmap alte/continuazioni e grant dati
Capacity Plus non sono ricostruiti. I messaggi Connect Plus senza MSG grezzo
restano diagnostica. Le frequenze manuali/previste sono [P], senza conferma RF.
Dettagli e formati in docs/MOTOTRBO.md. DMR convenzionale/IP Site Connect non
vengono classificati come trunking.
