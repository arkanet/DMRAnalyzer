# DMRAnalyzer 0.7.0

Integrazione di una rete dai log in un codeplug RadioFoundry fornito.

- Nome rete modificabile, precompilato con l’identità rilevata; nessun nome gestore
  dedotto arbitrariamente dai nomi dei log. Identità e riferimenti restano separati dal nome.
- Ruolo LCN controllo/traffico modificabile, corrispondente alla casella dell’editor.
  Le modifiche non cambiano la qualità delle evidenze originali.
- RX e TX sempre positive nei canali e nelle righe di sistema. TX=RX è il segnaposto
  RX-only per uplink ignoti; la TX può essere indicata esplicitamente.
- ZIP di fusione BIN apribile direttamente nel Codeplug Editor RadioFoundry,
  con manifest nativo e SHA-256. Le basi YAML producono YAML da estrarre e aprire.
- Rilettura BIN con controllo dei record della base per numero/slot, impostazioni,
  VFO e IDDB; blocco se i sistemi Tier III superano gli otto slot eseguibili.
- LCN dei grant dati senza MSG recuperati come candidati, con provenienza logger
  e senza attribuire loro una verifica CRC inesistente.
- TO compressi `(c)` non esportati come ID grezzi. Gli indirizzi grezzi con CRC valido
  restano utilizzabili. FLC marcati CRC-ERROR esclusi anche sotto tag PASSED.
- TG da evidenze decoder non confermate esclusi per default e includibili esplicitamente.
  Report dei contatti esportati/esclusi; ID privati mai nelle TGL o nell’ID proprio.
- AllCall nativa solo per 16777215. All Call locali/di zona/personalizzate conservano
  numero e tipo GroupCall. Nessuna All Call globale abilitata senza riscontro.
- Istruzioni manuali Markdown separate e incluse nei pacchetti, con nome, identità,
  ruolo LCN, RX/TX, CC, contatti, TGL e zone.
- Test sintetici per formato nativo, integrazione, dati preesistenti e identificativi;
  nessun codeplug o log personale incluso nel repository.
