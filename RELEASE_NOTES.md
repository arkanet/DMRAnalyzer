# DMRAnalyzer 0.8.1

Correzioni emerse dal confronto indipendente dei log, con regressioni sintetiche.

- Capacity Plus Site Status: bitmap solo sui segmenti iniziali/singoli (2/3).
  Ultimi segmenti e continuazioni (0/1) mantengono il rest channel, ma non creano
  falsi canali di traffico. I Neighbor conservano la propria codifica LCSS distinta.
- TG RAS: grant ripetuti e payload con sorgente/destinazione/orario coerenti possono
  usare annunci RAS di un altro file già attribuito alla stessa rete. Evidenza
  `ras_payload_correlated`, con riferimenti grant, payload e annuncio; nessun CRC16
  standard dichiarato valido. Senza supporto, con identità diversa o grant isolati,
  la destinazione resta debole e non viene proposta automaticamente.
- Grant concorrenti su LCN diversi non generano un’ancora arbitraria.
- Color Code consolidato per identità e portante ricevuta, con proposte e conflitti
  espliciti. Un file più grande non prevale su un altro CC ricevuto con evidenze forti.
  Nessun CC viene trasferito automaticamente a una frequenza soltanto interpolata.
- Riepilogo distinto per reti Tier III, gruppi MOTOTRBO, portanti locali candidate
  e inventari senza topologia; compatibilità mantenuta per i vecchi totali JSON.
- Editor, export e fusione BIN/YAML conservano TX valorizzata e aggiunte RX-only.
  Nessun log, codeplug o identificativo personale viene pubblicato.
