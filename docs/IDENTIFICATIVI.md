# Radio ID, talkgroup e All Call

Dalla versione 0.3.0, ogni rete ha un censimento degli identificativi con vista
**ALL** e filtro per **singolo sito**. I dati provengono dai `call_events` e dai
messaggi decodificati supportati. Le righe di eventi non diventano una prova
indipendente dell'identità della rete, della canalizzazione o del CRC.

## Consultazione

Nel rapporto, seleziona la rete in alto e usa il riquadro **Radio ID, talkgroup
e All Call**:

- **ALL**: un identificativo per rete, con l'elenco dei siti osservati;
- **Site n**: solo gli identificativi attribuiti a quel sito;
- **Sito non attribuito**: rete conosciuta o dichiarata, sito ancora ignoto;
- filtro per radio ID, TG, sole All Call o destinazioni da classificare;
- ricerca per ID decimale, esadecimale o etichetta, ordinamento e pagine da 50 righe;
- clic su una riga per fonti, provenienza dell'attribuzione e file/riga di esempio;
- **CSV della vista**: tutti i risultati del filtro, anche quelli nelle altre pagine.

Cliccando un sito nel grafo, anche il censimento passa alla vista di quel sito.
Il filtro del censimento rimane utilizzabile anche senza una topologia verificata.
Gli stessi numeri in reti diverse restano separati. Radio ID e TG sono namespace
diversi: un ID radio 40 non viene fuso con un TG 40.

## All Call

La classificazione automatica riconosce:

| ID decimale | ID hex | Significato |
| --- | --- | --- |
| 16777215 | 0xFFFFFF | All Call del sistema |
| 16777214 | 0xFFFFFE | All Call di zona / sottoinsieme, in una rete Tier III |
| 16777213 | 0xFFFFFD | All Call locale / sito, in una rete Tier III |

Il riferimento è ETSI TS 102 361-4 V1.11.1, allegato E.3.4, tabella E.4:
[documento ETSI](https://www.etsi.org/deliver/etsi_ts/102300_102399/10236104/01.11.01_60/ts_10236104v011101p.pdf).
Il riconoscimento del destinatario non prova la copertura effettiva della chiamata.

Per una All Call personalizzata, nel caricamento apri le opzioni e inserisci:

```text
HUGE:1;9999;Generale azienda
LARGE:12;0x1234;Chiamata generale
```

La classificazione è indicata come **manuale**, resta limitata alla rete scelta
e si applica soltanto se il destinatario è stato realmente osservato. Non vengono
creati TG dalla sola configurazione, né trasformati radio ID in TG per coincidenza
numerica. `*` come rete permette una regola globale, se voluta esplicitamente.
La dicitura All Call nel tipo di evento è conservata come indicazione del logger,
con origine distinta dalla classificazione standard e da quella manuale.

## Attribuzione a rete e sito

Ordine di risoluzione:

1. Identità della sorgente verificata dai messaggi ripetuti nel decoded log.
2. Associazione esplicita del file a rete/sito, senza contraddire un'identità ricevuta.
3. Frequenza del file corrispondente a un unico controllo/sito ricevuto.
4. Frequenza corrispondente a un unico canale annunciato nella mappa della cattura:
   è una correlazione, indicata come tale, non una conferma RF indipendente.
5. Rete predefinita dichiarata dall'utente, con sito ignoto.
6. Gruppo **Non attribuiti** se le informazioni sono assenti o ambigue.

I nomi `LCN-…-Controllo` e il Color Code da soli non attribuiscono automaticamente
un file a una rete. Se due reti ricevute usano la stessa frequenza, gli eventi non
vengono assegnati arbitrariamente a una delle due.

Un archivio di soli `call_events` può ora produrre un rapporto di censimento.
La topologia rimane vuota. Se conosci le sorgenti, puoi impostare le associazioni:

```text
*LCN-412-Controllo*call_events.log;HUGE:1;1
*LCN-406-Controllo*call_events.log;HUGE:1;2
```

Campi: pattern del nome del file, chiave rete, sito facoltativo. Sono ammessi `*`
e `?`. Due pattern che assegnano lo stesso file a contesti diversi sono rifiutati.
Queste sono dichiarazioni dell'utente, non identità radio verificate. Anche un
sito dichiarato è consultabile nel filtro, senza creare un nodo nel grafo.

Opzioni equivalenti da CLI:

```json
{
  "event_network": "HUGE:1",
  "source_bindings": [
    {"pattern": "*LCN-412-Controllo*call_events.log", "network": "HUGE:1", "site": 1},
    {"pattern": "*LCN-406-Controllo*call_events.log", "network": "HUGE:1", "site": 2}
  ],
  "all_calls": [
    {"network": "HUGE:1", "id": 9999, "label": "Generale azienda"}
  ]
}
```

## Qualità dei dati e conteggi

- **Osservazioni**: righe/messaggi che contengono l'identificativo; non è il numero
  di chiamate, trasmissioni PTT o persone.
- **Eventi/file**: EVENT_ID distinti per identificativo e file. Gli aggiornamenti
  della durata dello stesso evento non aumentano questo contatore. File diversi
  possono documentare la stessa chiamata, quindi non equivale a chiamate uniche.
- **Prima/ultima osservazione**: orario del logger, senza conversioni di fuso.
- **Corrispondenti**: radio/TG associati nei messaggi osservati, non una rubrica
  o una prova di appartenenza permanente a un gruppo.
- Nei `call_events`, FROM è un radio ID; TO è un TG solo se il tipo di evento è
  esplicitamente di gruppo, oppure il destinatario corrisponde a una All Call
  riconosciuta/configurata. TO privati sono radio ID. Le altre destinazioni sono
  conservate nel namespace **destinazione incerta**. Il contenuto di un pacchetto
  dati non viene usato per inventare il tipo di chiamata.
- I grant ETSI singoli in chiaro e Connect Plus Voice User con parola grezza sono
  letti con CRC16 ricalcolato. Gli aggiornamenti Capacity Max Open contengono TG
  completi; i campi TG compressi a 10 bit di Advantage non vengono spacciati per
  ID completi a 24 bit.
- I FLC voce di gruppo/individuali PASSED sono indicazioni del decoder: il loro
  codice di integrità non è ricalcolato come se fosse un CRC16 CSBK. Le righe
  FAILED, i CSBK protetti, quelli con CRC errato e gli MBC non riassemblati non
  alimentano la tabella degli identificativi verificati a livello CSBK.
- Un ID nel logger può derivare da una decodifica errata. Il censimento non
  attribuisce nomi, proprietari o identità personali agli indirizzi numerici.

Gli export completi aggiungono `Radio_ID.csv`, `Talkgroup.csv` e `Destinazioni.csv`,
con una vista ALL e le viste per sito chiaramente indicate. TXT, JSON e HTML offline
contengono lo stesso censimento. Lo ZIP include tutti gli export; il CSV della
vista corrente è disponibile anche separatamente nel rapporto.

## Qualità e mappatura nel codeplug (0.7.0)

Il JSON conserva `evidence_level` e `export_default` per ogni identificativo:

| Evidenza | Export predefinito | Significato |
| --- | --- | --- |
| `crc16_raw` | Sì | Indirizzo a 24 bit letto da CSBK supportato con CRC16 ricalcolato |
| `event_logger` | Sì, secondo il tipo evento | Asserzione del logger; nessuna verifica CRC indipendente |
| `repeated_decoder` | Sì | Almeno tre osservazioni decoder-only, senza equipararle a un CRC verificato |
| `unconfirmed_decoder` | No | Uno/due FLC; inclusione soltanto con opzione esplicita |

Le destinazioni incerte restano escluse anche abilitando le evidenze deboli.
Gli indirizzi individuali riservati oltre `0xFFFCDF` non diventano contatti utente.
I grant renderizzati senza MSG, compresi quelli dati privati, restano evidenze
logger; LCN e TS vengono conservati come candidati, senza dichiararli CRC-verificati.
Radio ID e TG possono avere lo stesso numero e producono riferimenti distinti.
Le TGL contengono soltanto i gruppi della rete/siti selezionati, in blocchi da 32.

I grant standard 48, 51, 53, 54 e 55 indirizzano chiamate individuali (voce/dati);
49, 50, 52 e 56 indirizzano gruppi. Un grant dati privato non crea un TG. Solo
`0xFFFFFF` usa il tipo RadioFoundry AllCall; locale `0xFFFFFD`, zona `0xFFFFFE`
e All Call personalizzate mantengono il proprio numero come GroupCall.

SDRTrunk aggiunge `(c)` ai TG visualizzati in forma compressa. Questi TO non
sono copiati come numeri grezzi: senza una parola originale verificabile, restano
esclusi. Se un decoded log contiene il grant con MSG e CRC valido, il censimento
usa il suo campo originale a 24 bit. Non si aggiunge una seconda destinazione
con il numero visualizzato. I contatori delle esclusioni sono in
`identifier_diagnostics` e nel riquadro Integrità del rapporto. Un FLC marcato
esplicitamente CRC-ERROR viene scartato anche se la riga inizia con PASSED.

Riferimenti primari per verificare opcode e visualizzazione:
[Opcode SDRTrunk](https://github.com/DSheirer/sdrtrunk/blob/master/src/main/java/io/github/dsheirer/module/decode/dmr/message/data/csbk/Opcode.java)
e [DMRTalkgroup SDRTrunk](https://github.com/DSheirer/sdrtrunk/blob/master/src/main/java/io/github/dsheirer/module/decode/dmr/identifier/DMRTalkgroup.java).

## Indirizzi RAS e voce Motorola (0.8.0)

Gli indirizzi grezzi dei grant RAS sono censiti quando la destinazione si ripete e
la sorgente è correlata a un’identità SLC CRC8 verificata con ALOHA RAS coerenti.
La loro evidenza è `ras_correlated`, non `crc16_raw`. I contatti individuali visti
una sola volta in quei grant restano deboli. I FLC Motorola CAP+ ENCRYPTED VOICE
CHANNEL USER alimentano i TG anche quando non contengono la parola GROUP: quel
formato voce, da solo, non attribuisce una portante a Capacity Plus.

Un TG su portanti Tier II diverse rimane in namespace distinti. Non si trasferisce
la rubrica di una portante ad altre solo perché la frequenza o il numero TG è simile.


### Correlazioni RAS fra file (0.8.1)

`ras_payload_correlated` richiede almeno tre grant RAS grezzi coerenti della stessa
coppia sorgente/destinazione, tipo di indirizzo, LCN e slot, un payload dello stesso
tipo entro dieci secondi e un’identità SLC già attribuita. Gli annunci RAS coerenti
possono provenire da un altro file attribuito alla stessa rete; frequenza uguale,
TG uguale o nome del file non bastano. Grant grezzo e testo contraddittori e grant
concorrenti su LCN diversi non sono usati per questo percorso.

L’export propone il TG correlato mantenendo le fonti e la confidenza. Non è una
nuova verifica CRC16 e non implica decifrazione della voce. Gli ID individuali
rimangono contatti privati opzionali, mai membri di liste TG. Nessuna All Call
viene creata dal solo flag BROADCAST o dal valore 255.
