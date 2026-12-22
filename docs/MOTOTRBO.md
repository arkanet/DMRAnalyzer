# Supporto MOTOTRBO

DMRAnalyzer 0.2.0 distingue tre famiglie. “MOTOTRBO” non identifica un unico
formato di trunking e non implica un piano di frequenza universale.

| Famiglia | Identità richiesta | Canali e Neighbor analizzati | Frequenze |
| --- | --- | --- | --- |
| Capacity Max / Tier III | Almeno 3 ALOHA coerenti, CRC16 valido | Neighbor ETSI, grant standard, aggiornamenti Open System e Advantage | Piano Tier III inferito da ancore coerenti oppure manuale |
| Capacity Plus, anche segnalazione Neighbor multi-site | Almeno 3 SLC rest notification e/o CSBK Neighbor coerenti, CRC8/CRC16 validi | Rest LSN, Neighbor nel primo frammento, bitmap voce iniziale LSN 1–8 | Mappa esplicita per sito; nessun piano lineare automatico |
| Connect Plus | Almeno 3 SLC Control Channel coerenti, CRC8 valido | CSBK Neighbor e Voice Channel User con MSG completo | Mappa esplicita per sito; nessun piano lineare automatico |

Il numero di rete e il Color Code non vengono usati per unire famiglie diverse.
I payload vocali e i dati cifrati non vengono decodificati.

## Capacity Max

Il FID Motorola `0x10` non basta da solo per classificare una rete: è condiviso
con Capacity Plus. Si controllano anche opcode e identità ripetuta.

- ALOHA: opcode 25, identità Tier III nei bit 40–55.
- Open System Update: opcode 33, LPCN nei bit 16–27; attività TS1 nei bit 32–55,
  TS2 nei bit 56–79.
- Advantage Update: opcode 34, primo LPCN nei bit 16–27 e secondo nei bit 48–59;
  i rispettivi campi di attività sono 28–37/38–47 e 60–69/70–79.

Un LPCN viene riportato soltanto se diverso da 0/4095 e almeno un campo di attività
è presente. Gli aggiornamenti indicano attività, non una conferma della frequenza
RF del canale. Il rapporto conserva l'origine `capacity_max_open_update` oppure
`capacity_max_advantage_update`, distinta dai grant ETSI.

## Capacity Plus e Connect Plus

Queste famiglie usano numeri locali al sito. Qui:

```text
LCN = (LSN + 1) // 2
TS = ((LSN - 1) % 2) + 1
```

Il valore non segue la convenzione CHANID Tier III `2 × LPCN + TS`.
Capacity Plus: LSN 1–16, LCN 1–8. Connect Plus: LSN 1–30, LCN 1–15.
In Connect Plus Voice Channel User il campo grezzo è decrementato di uno,
come nel decoder SDRTrunk, prima della conversione LSN → LCN/TS.

Il rest channel Capacity Plus può cambiare. Il programma conserva tutti i rest
LSN osservati invece di eleggere un controllo permanente. La frequenza del file
con identità ricevuta è `[R]`, ma non viene attribuita automaticamente al rest
LSN contenuto nel messaggio. Per questo la colonna LCN controllo può restare `?`
mentre la tabella dei canali annunciati mostra più rest LSN/LCN.

Capacity Plus non offre qui un'identità NET come quella del Tier III. Per evitare
fusioni tra impianti distinti, ogni file ha un gruppo `FILE-…` separato per default.
Se sai che più log appartengono alla stessa rete, indica lo stesso **Gruppo
Capacity Plus**, per esempio `RETE1`. È un'etichetta dell'analisi, non un NET radio.
La cattura di un singolo file deve comunque avere un sito dominante al 90%.

### Mappa esplicita

Nel modulo web, usa una riga per canale, separata da punto e virgola:

```text
CAPACITY_PLUS:RETE1;2;3;460.50000
CONNECT_PLUS:12;2;15;461.00000
```

Campi: chiave rete/gruppo, sito, **LCN fisico**, RX in MHz. Non inserire un LSN.
Una stessa coppia sito/LCN può avere frequenze diverse in reti diverse. Due
frequenze contraddittorie per la stessa chiave sono rifiutate.

Equivalente nelle opzioni CLI:

```json
{
  "capacity_plus_group": "RETE1",
  "channel_map": [
    {"network": "CAPACITY_PLUS:RETE1", "site": 2, "channel": 3, "frequency_mhz": "460.50000"},
    {"network": "CONNECT_PLUS:12", "site": 2, "channel": 15, "frequency_mhz": "461.00000"}
  ]
}
```

Le frequenze della mappa sono `[P]`: fornite dall'utente, non confermate dalla
correlazione grant/RF. Senza mappa restano `[U]`. Un piano lineare manuale viene
ignorato per Capacity Plus/Connect Plus e il rapporto lo segnala.

## Integrità e limiti

- CSBK singoli: CRC16-CCITT, polinomio `0x1021`, init 0, XOR `0x5A5A`.
- SLC: parola di 36 bit, CRC8 polinomio `0x07`, init 0, residuo richiesto zero.
- Il tag PASSED non sostituisce il CRC; nessuna correzione aggiuntiva viene
  applicata ai byte del log.
- PF=1, RAS con CRC alternativo e sequenze MBC non riassemblate non sono promossi
  come segnalazione ordinaria verificata.
- Capacity Plus: non sono ancora ricostruiti bitmap voce alte, continuazioni
  Site Status e grant dati. I Neighbor in frammenti di continuazione non entrano
  nel grafo.
- Connect Plus: alcune versioni di SDRTrunk non stampano il MSG esadecimale per
  Neighbor e Voice Channel User. Queste righe sono contate in
  `motorola_unverified` nelle evidenze; non diventano archi o traffico con CRC
  dichiarato valido. Servono log con parola grezza per verificarle.
- Captures prive di identità ripetute non vengono trasformate in reti usando
  soltanto nomi dei file, riepiloghi o Color Code.
- DMR convenzionale e IP Site Connect non sono trattati come reti trunking;
  il solo marchio MOTOTRBO non permette di ricostruire siti e Neighbor.

L'implementazione è coperta da fixture sintetiche e dalla demo **Esempio MOTOTRBO**
con tutte e tre le famiglie. Non è una certificazione di interoperabilità su ogni
variante o versione firmware Motorola; i formati non interpretati restano espliciti.

## Origine dei layout

Implementazione indipendente dei campi, con riscontro nel codice SDRTrunk alla
revisione `686262788ae7ad4288de32ab6705ff05b0881f7b`:

- [CSBK Motorola](https://github.com/DSheirer/sdrtrunk/tree/686262788ae7ad4288de32ab6705ff05b0881f7b/src/main/java/io/github/dsheirer/module/decode/dmr/message/data/csbk/motorola)
- [SLC Motorola e identità](https://github.com/DSheirer/sdrtrunk/tree/686262788ae7ad4288de32ab6705ff05b0881f7b/src/main/java/io/github/dsheirer/module/decode/dmr/message/data/lc/shorty)
- [DMRLsn](https://github.com/DSheirer/sdrtrunk/blob/686262788ae7ad4288de32ab6705ff05b0881f7b/src/main/java/io/github/dsheirer/module/decode/dmr/channel/DMRLsn.java)
- [CRC DMR](https://github.com/DSheirer/sdrtrunk/blob/686262788ae7ad4288de32ab6705ff05b0881f7b/src/main/java/io/github/dsheirer/edac/CRCDMR.java)
- [Brochure Motorola Connect Plus: 15 ripetitori per sito](https://www.motorolasolutions.com/content/dam/msi/docs/business/solutions/business_solutions/on-site_voice_and_data_communications/integrated_voice_solutions_for_retail/_documents/mot_mototrbo_connect_plus_brochure_en_031214.pdf)

Nessun sorgente Java è incluso nel pacchetto. I numeri dei bit sono da zero,
MSB first; il CRC dei CSBK segue gli 80 bit informativi.

## Export convenzionale RadioFoundry (0.5.0)

Capacity Plus e Connect Plus possono produrre YAML RadioFoundry come portanti
DMR convenzionali RX, con slot selezionabili, TG, liste RX e zona per rete.
Questo percorso non implementa l'inseguimento trunking di queste famiglie.
Per istruzioni, dati mancanti, suddivisione di liste/zone e limiti:
[Codeplug RadioFoundry](CODEPLUG.md#canali-dmr-convenzionali-per-capacity-plusconnect-plus-050).


### Site Status e Neighbor: codifiche distinte

Il Site Status (opcode 62) usa SegmentIndicator: 0 continuazione, 1 ultimo,
2 primo, 3 singolo. Solo 2/3 hanno una bitmap voce iniziale. Il Neighbor (opcode 59)
usa LCSS: 0 singolo, 1 primo, 2 ultimo, 3 continuazione. Il rest LSN viene conservato
anche nei frammenti non iniziali, senza interpretarne il payload come nuova bitmap.

Riferimenti di formato del decoder SDRTrunk (implementazione DMRAnalyzer indipendente):
- [SegmentIndicator](https://github.com/DSheirer/sdrtrunk/blob/master/src/main/java/io/github/dsheirer/module/decode/dmr/message/data/csbk/motorola/SegmentIndicator.java)
- [CapacityPlusSiteStatus](https://github.com/DSheirer/sdrtrunk/blob/master/src/main/java/io/github/dsheirer/module/decode/dmr/message/data/csbk/motorola/CapacityPlusSiteStatus.java)
- [LCSS](https://github.com/DSheirer/sdrtrunk/blob/master/src/main/java/io/github/dsheirer/module/decode/dmr/message/type/LCSS.java)

I frammenti non vengono riassemblati: una bitmap alta o un indirizzo spezzato non
è inferito dai byte di una continuazione. Frequenza di cattura e numero del rest
LSN restano distinti finché manca una mappa o correlazione specifica.

## Capacity Plus nativo sperimentale (0.14.0)

Nel pannello codeplug, per una rete Capacity Plus, **Esportazione Motorola** offre:

| Target | Risultato |
| --- | --- |
| RadioFoundry standard | Ripiego precedente: canali DMR fissi, slot espliciti, contatti/TGL e zona |
| DM32-nxdn-p25 sperimentale | Sistema nativo Capacity Plus in contenitore T3 con `capPlus: true`, rest channel dinamico |

Il secondo target è opt-in. Non cambia la classificazione dell'analisi: **Capacity
Plus rimane Capacity Plus**, non Tier III. MODEL 0/NET 0 sono campi inattivi del
contenitore, non identità Motorola ricavate dai log. Gruppo di cattura e sito
originali restano nel profilo e nel catalogo trunk.

### Verifica della sorgente

Il repository segnalato [W5ADH Capsule+](https://github.com/w5adh/CAPSULE-PLUS),
revisione `2c2f1dae6c1180707664087d83c0e06e8b86b7b3`, costruisce da
RadioFoundry `e89121e97a314f0ddd0475f848713ba10710d7db` e dalle proprie patch.
Il suo main esaminato non contiene l'opzione Capacity Plus dello screenshot.
Anche RadioFoundry main `5d37d02cdca8b6bf19c9e997a5a0e2b8dfe38a94` esaminato
non la implementa. Non viene quindi dichiarata una compatibilità Capsule+ nativa
che non è stata verificata.

L'opzione e il formato sono presenti in
[DM32-nxdn-p25](https://github.com/donttellmeimcute/DM32-nxdn-p25), revisione
`055fd17205a04df768b9554015a2176acf8efa40`, in
`integration/cps/capacity-plus.patch`, con test e istruzioni nel README.
Il target DMRAnalyzer usa questa ABI sperimentale:

- `capPlus` = bit 0x4000 delle opzioni T3;
- `capPlusTx` = bit 0x0800, sempre **false** nelle aggiunte;
- `dialGroups` = bit 0x2000, sempre **false**;
- sistema e canali RX-only, autenticazione e registrazione disabilitate;
- `noRoaming: true`, niente piano lineare o whitelist/roaming Tier III.

L'implementazione firmware della fork non viene copiata. Il codec MIT
RadioFoundry già incorporato riconosce le opzioni aggiunte dall'adattatore;
la build applica soltanto le costanti dell'interfaccia nella copia temporanea
del codec, lasciando intatta la checkout. Le prove esterne applicano invece le
patch reali dell'editor e confrontano YAML, BIN e fusione.

### Compilazione del codeplug

1. Seleziona un solo sito per sistema. Più reti single-site possono essere
   esportate insieme, ciascuna con propri contatti/TGL e mappatura.
2. Completa una mappatura per ripetitore: **LCN fisico 1–8**, RX e CC 0–15.
   Non inserire gli LSN. RX e LCN duplicati/contraddittori sono rifiutati.
3. Marca almeno un ripetitore come controllo/seme della ricerca. Questa spunta
   non rende fisso il rest channel e non certifica che la frequenza di cattura
   corrisponda al rest LSN annunciato.
4. Accetta esplicitamente dati provvisori per frequenze/LCN manuali, candidati
   o previsti. Le evidenze originali restano inalterate.
5. I TG nativi sono 1–255. Gli altri TG/All Call restano nel censimento e le
   esclusioni sono elencate nella verifica. Contatti privati non vengono aggiunti.
   Con monitor di tutti i gruppi disattivato, i canali logici usano contatti/TGL.
6. Scarica YAML/ZIP per l'editor compatibile oppure carica la base BIN/YAML nel
   pannello fusione. Il BIN conserva flag, canali, contatti e dati preesistenti.

I canali logici sono associati al sistema; lo slot di avvio non è un vincolo
al timeslot di traffico. L'inseguimento delle chiamate è affidato al firmware.
L'esportazione non abilita TX/PTT, non ricava ID propri o chiavi e non estende il
supporto a Linked Capacity Plus, RAS, dati, chiamate private o emergenze.
Il codice è verificato con frame sintetici, import/rilettura dell'editor e browser,
**non con una prova radio su un impianto reale**. Il solo salvataggio dei flag non
rende compatibile un firmware che non implementa Capacity Plus.
