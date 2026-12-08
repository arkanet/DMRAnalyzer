# Profili di rete ed export RadioFoundry

La versione 0.4.0 aggiunge un export di test **SOLO ASCOLTO**. Il punto di partenza
è un profilo indipendente dal produttore, non un elenco di frequenze appiattito.
La stessa rete è identificata da MODEL + NET; ogni sito, canale, TG, contatto e
lista conserva la relazione con quella rete. Il riuso di MODEL/NET in impianti
indipendenti rimane un caso che richiede verifica dell'operatore.

## Dati e provenienza

| Dato | Origine / trattamento |
| --- | --- |
| Network Model e Network ID | Identità verificata nei messaggi ripetuti |
| Site ID e Neighbor | Sorgenti ricevute e annunci diretti; non si inventano reciprocità |
| LCN, RX, Color Code | Dati ricevuti/annunciati o candidati; stato conservato |
| PAR, categoria A/B, registrazione richiesta | Bit degli ALOHA con CRC valido, con conteggi e sito |
| TG e radio ID | Censimento per rete e sito, con fonte e livello di integrità |
| Liste TG | Generazione con riferimenti esclusivi alla rete; massimo 32 membri per lista |
| Radio ID proprio | Non copiato dagli ID osservati: dato da fornire dall'operatore |
| K e PSN per autenticazione | Non dedotti; restano assenti nel profilo |
| Key ID di cifratura voce | Diagnostica separata per rete: non è K e non autorizza la registrazione |
| RoIP | Protocollo, endpoint e porta non configurati; nessun servizio IP inventato |
| TX, split e credenziali | Dati da verificare/fornire: non ricavati dalla sola frequenza RX |

Il flag Reg negli ALOHA indica che il sito richiede registrazione. Non dimostra
che sia richiesta autenticazione con K, né rivela una chiave o un Key ID utile
all'accesso. Un evento `ENCRYPTION ALGORITHM:DMRA AES256 KEY:1` censisce un
identificatore di cifratura voce, non il segreto di registrazione del network.

Un indirizzo gateway DMR o un datagramma IP non costituisce una configurazione
RoIP completa. I dati del gestore, quando disponibili, potranno completare il
profilo senza mischiare reti diverse. Questa versione non configura un accesso TX.

## Dal rapporto al codeplug

Nel riquadro **Codeplug per reti selezionate · RadioFoundry**:

1. Seleziona una o più reti e i siti da usare.
2. Verifica categoria A/B e Color Code. Dalla 0.4.1 ogni sito mostra una tabella
   dei propri LCN: il CC master è precompilato dal valore rilevato e modificabile;
   ciascun LCN di traffico ha un campo CC indipendente. Senza CC proprio, eredita
   il master del sito. Un CC di traffico già rilevato rimane indipendente dal master.
   Le modifiche sono manuali, valgono da 0 a 15 e non sovrascrivono le evidenze.
3. Se decidi di testare LCN candidati o frequenze previste, abilita l'opzione
   apposita: il rapporto di verifica conserva l'accettazione dei dati provvisori.
4. Scegli se includere anche i contatti radio privati e se seguire tutti i TG.
5. Premi **Verifica selezione**. Gli errori impediscono il YAML; gli avvisi
   descrivono, tra l'altro, traffico non mappato e possibili limiti vendor.
6. Scarica il YAML o il pacchetto ZIP. Il JSON dei profili è disponibile anche
   se il target non può ancora generare un codeplug completo.

Un sistema logico corrisponde a una rete, non a ogni singolo sito o portante.
I controlli e i canali di traffico selezionati entrano nella tabella di quel sistema.
Le liste e le zone fanno riferimento soltanto ai contatti e ai canali della rete.
Lo stesso TG o radio ID presente in due reti produce due contatti distinti.

I contatti All Call di sistema 0xFFFFFF usano `AllCall`. Le destinazioni locali,
di zona e personalizzate usano `GroupCall`, conservando il loro numero: l'importer
RadioFoundry forza invece qualsiasi contatto di tipo `AllCall` a 0xFFFFFF.

**Segui tutti i TG della rete** è un'opzione del sistema RadioFoundry: quando è
attiva prevale sulle liste RX anche nei canali con lista. Disattivala per usare le
liste dei TG. Le osservazioni non certificano la disponibilità di voce in chiaro.

## Limiti del target

Il target è il formato qdmr YAML con estensione `radioFoundry`, verificato con
RadioFoundry alla revisione `72242ab0cea6bb463863e0fa5aa0bb4f8187b548`.

- Massimo 8 sistemi Tier III eseguiti dalla radio.
- Formato editor: 256 voci di sistema complessive nel codeplug, inclusa la base;
  nessun limite di otto LCN per singola rete nel formato.
- Firmware attuale: carica otto mappature esplicite per sistema e quattro controlli;
  il piano fisso e l’apprendimento possono risolvere altri LCN.
- Whitelist: otto identificativi Site opzionali per sistema. Vuota ammette tutti
  i siti della stessa MODEL/NET e categoria; non è il numero totale dei siti.
- Massimo 1024 contatti, 76 liste RX, 32 membri per lista, 1024 canali utente,
  68 zone e 80 canali per zona.
- Un LCN associato a frequenze o CC diversi nella stessa rete blocca l'export:
  seleziona un sottoinsieme coerente. Non si trasformano silenziosamente i siti
  in sistemi separati per aggirare il problema.
- Nessun troncamento automatico: un limite superato è un errore esplicito.
- I TG sono distribuiti su liste da 32; non si aggiungono radio privati alle liste.
- Dati non attribuiti e reti solo dichiarate restano consultabili nel JSON.
- Capacity Plus e Connect Plus usano il percorso DMR convenzionale RX dalla 0.5.0;
  non vengono convertiti in sistemi Tier III.

Il roaming Tier III rimane abilitato all'interno del sistema e dei siti selezionati.
La whitelist limita i siti ammessi; non equivale a roaming fra sistemi diversi.
I canali futuri appresi via radio dipendono dal firmware e dagli annunci supportati.

RadioFoundry privilegia la segnalazione ETSI. L'identificazione di una rete come
Hytera/Capacity Max da parte dell'analizzatore non garantisce che RadioFoundry
possa seguirne tutte le estensioni. Gli ALOHA FID0 osservati sono conservati nel
profilo e l'export avvisa quando non sono confermati sul sito scelto.

## Importazione e contenuti

Apri il Codeplug Editor RadioFoundry, conserva una copia del codeplug aperto e
importa il YAML tramite **Open File**. Il file sostituisce le tabelle dell'editor,
non esegue un merge con quelle precedenti. L'importazione mantiene alcune
impostazioni/chiavi già presenti per identità coincidenti, secondo RadioFoundry;
per un test isolato parti da un codeplug nuovo.

Il sistema e tutti i canali hanno TX disabilitato. K e PSN non sono nel YAML;
l'autenticazione è disabilitata per questo profilo RX. Le frequenze TX delle
voci di sistema e dei canali sono sempre positive. Se l’uplink non è noto,
TX=RX è il segnaposto in sola ricezione richiesto per validare e salvare il codeplug.
Puoi indicare una TX diversa esplicitamente; non viene ricavata da uno split presunto.

Il pacchetto scaricato contiene:

- `Network_Profile.json`: soltanto le reti selezionate, con selezione dei siti,
  dati originali, provenienza e campi sconosciuti espliciti;
- `Verifica.json`: errori, avvisi, canali inclusi/esclusi e configurazione del target;
- `LEGGIMI.txt`: istruzioni di importazione;
- `RadioFoundry_RX.yaml`: presente soltanto se la verifica non rileva errori.

Il rapporto HTML offline genera gli stessi export senza server o collegamenti
esterni. Il pacchetto generale dell'analisi include anche tutti i profili JSON.
Per altri software si può aggiungere un adattatore sullo stesso schema
`dmranalyzer.network-profile.v1`, senza ricostruire o appiattire le relazioni.

## Verifiche e riferimenti

Test: separazione di reti e namespace, riferimenti TG/lista/sistema, All Call,
sottoinsiemi di siti, limiti, conflitti, mappe provvisorie e flag RX. La verifica
con i moduli ufficiali RadioFoundry copre importazione YAML, assenza di campi
scartati, validazione e round trip binario. Non è una prova sull'hardware RF.

- [RadioFoundry: formato YAML](https://radiofoundry.org/docs/spec/qdmr-yaml)
- [RadioFoundry: record Tier III e limiti](https://radiofoundry.org/docs/spec/dmr-trunking-codeplug)
- [RadioFoundry: autenticazione e motore Tier III](https://radiofoundry.org/docs/spec/dmr-trunking)
- [Sorgenti RadioFoundry usati per la verifica](https://github.com/RadioFoundry/RadioFoundry/tree/72242ab0cea6bb463863e0fa5aa0bb4f8187b548/site/static/js/codeplug)

## Correzioni CC e contenitori lunghi (0.4.1)

La selezione JSON conserva `siteColorCodes` per i master modificati e
`channelColorCodes` per le modifiche a sito/LCN/frequenza. Lo stesso LCN di reti o
siti diversi non condivide automaticamente la modifica. Il rapporto di verifica
conserva l'origine del CC di ogni voce: ricevuto sul master, ricevuto sul LCN,
modificato sul master o modificato sul LCN. Il campo CC generale della 0.4.0 è
sostituito nell'interfaccia dai campi per master e LCN.

Le modifiche CC e le selezioni vengono conservate anche nel rapporto HTML salvato
e nel relativo ZIP. In evidenze e profili, i valori originali acquisiti rimangono
separati dalle modifiche manuali.

Le tabelle e gli elenchi con più di 20 record hanno scorrimento interno e altezza
limitata. Le intestazioni delle tabelle rimangono visibili durante lo scorrimento;
la tastiera può dare il focus al contenitore. I record non vengono eliminati e
gli export restano completi. Filtrando a 20 record o meno, l'altezza torna libera.
La paginazione del censimento rimane disponibile; la stampa espande i contenitori.

## Correzioni LCN/RX, selezione per riga e PAR (0.4.2)

Ogni riga, controllo o traffico, espone LCN, RX in MHz e CC modificabili.
Il valore acquisito e il tag originale rimangono visibili sotto i campi LCN/RX.
Un dato sconosciuto è un campo vuoto da completare, non una riga disabilitata.
La casella di ogni riga decide se includerla; quella master seleziona/deseleziona
anche il traffico del sito, che può poi essere scelto individualmente.
Le righe selezionate con dati mancanti bloccano il YAML quando si includono i dati
provvisori; senza questa opzione il traffico provvisorio resta escluso con avviso.

La selezione JSON aggiunge `channelEdits`: chiave `id` stabile della riga acquisita,
`enabled`, `channel`, `rxHz` e, se modificato, `colorCode`. La chiave continua a
identificare la stessa riga dopo una correzione di LCN o frequenza. I siti della
selezione sono quelli con almeno una riga inclusa. I valori originali nei profili
non vengono sostituiti; `Verifica.json` conserva le correzioni manuali applicate.
Gli overlay CC precedenti rimangono supportati. Le correzioni di LCN/RX richiedono
l'accettazione esplicita dei dati provvisori per l'export RadioFoundry.

**PAR rete** è distinto da **Categoria radio**:

| PAR | Categorie ammesse |
| --- | --- |
| 00 | Nessuna A/B: impedisce il YAML RadioFoundry |
| 01 | A |
| 10 | B |
| 11 | A e B; il codeplug della radio ne sceglie una |

Il valore iniziale usa le osservazioni acquisite per ogni sito. Un PAR manuale
è conservato in `selection.par` (0..3, null per acquisito) ed è una supposizione
dell'operatore, accompagnata da avviso. Non modifica il PAR trasmesso dalla rete
né le osservazioni originali. Nel YAML la categoria rimane sempre `a` oppure `b`.
La verifica riporta sia l'override sia le osservazioni per sito.

Anche Capacity Plus/Connect Plus permettono di completare e selezionare le righe
nel profilo JSON. Le modifiche non cambiano la famiglia di protocollo acquisita:
il target RadioFoundry Tier III continua a rifiutarle come sistemi Tier III.
LCN/RX/CC, caselle e selettori PAR/categoria sopravvivono al salvataggio del
rapporto HTML e alla sua riapertura offline.

## Interfaccia e compatibilità per protocollo (0.4.3)

PAR e categoria A/B compaiono soltanto nei profili Tier III. I profili Capacity
Plus e Connect Plus conservano LCN, RX, CC e selezione delle righe, ma non espongono
questi campi Tier III. In Capacity Plus la portante ricevuta non viene etichettata
come controllo Tier III. La classificazione del protocollo acquisita resta invariata.

La compatibilità del target viene mostrata prima del download: selezionando anche
una sola famiglia non supportata, il pulsante YAML è disabilitato con motivo
esplicito. La selezione non viene ridotta automaticamente alle sole reti compatibili.
JSON e ZIP dei profili rimangono disponibili. Un protocollo non supportato è
segnalato separatamente da una topologia Tier III non verificata o da campi mancanti.

Il JSON selezionato contiene anche `export_target` con il risultato della verifica
di compatibilità per rete. Lo ZIP senza YAML spiega il motivo in `LEGGIMI.txt` e
conserva selezioni/correzioni in `Network_Profile.json` e diagnostica in `Verifica.json`.
La stessa interfaccia e le correzioni rimangono disponibili nel rapporto HTML offline.

## Canali DMR convenzionali per Capacity Plus/Connect Plus (0.5.0)

Il target RadioFoundry offre due percorsi nello stesso YAML:

| Rete | Contenuto importato |
| --- | --- |
| Tier III verificata | Sistema Tier III e relativa mappa, canali, TG/liste e zone |
| Capacity Plus / Connect Plus | Canali DMR convenzionali RX, contatti TG, liste RX e zona della rete |
| Inventario o protocollo sconosciuto | Profilo JSON con diagnostica; nessuna conversione automatica |

Le note delle versioni 0.4.x sopra descrivono il precedente limite del target.
La 0.5.0 abilita il YAML convenzionale per le famiglie Capacity Plus/Connect Plus,
mostrando esplicitamente la modalità nel riquadro di rete e nella verifica.
Non crea un sistema trunking RadioFoundry per queste famiglie e non finge di
implementare registrazione, rest-channel tracking o roaming proprietario.

Per esportare:

1. Seleziona rete e righe delle portanti da includere.
2. Completa RX e CC. LCN può rimanere sconosciuto nel percorso convenzionale:
   il canale usa direttamente frequenza, CC e slot. La numerazione originale
   resta nel profilo e nella verifica. Righe selezionate con RX/CC mancanti
   bloccano il YAML; le righe deselezionate non vengono esportate.
3. Scegli **TS1**, **TS2** o **TS1 + TS2** nella colonna Slot RX. Il valore
   iniziale include entrambi: due canali sulla stessa portante. Con un solo slot,
   viene creato un canale per portante. Più righe della stessa portante, sito e CC
   sono riunite, conservando l'unione degli slot e la provenienza.
4. Accetta i dati provvisori per frequenze previste o modificate manualmente.
5. Scarica il YAML o il pacchetto codeplug ZIP, quindi usa **Open File** in
   RadioFoundry. L'importazione sostituisce le tabelle aperte: conserva una copia.

Un solo TG produce un contatto associato a ciascun canale. Più TG producono una
lista RX, sempre collegata ai canali della stessa rete. Sono inclusi solo TG dei
siti selezionati o attribuiti alla rete senza sito specifico; i radio ID privati
opzionali non entrano nelle liste RX. All Call personalizzate/locali conservano
l'ID numerico. La sola All Call 0xFFFFFF usa il tipo AllCall.

Sopra 32 TG le liste sono suddivise e ogni combinazione portante/slot viene
replicata per lista, con avviso. La zona della rete contiene i canali generati;
sopra 80 canali viene suddivisa in più zone numerate. I limiti globali continuano
a bloccare il file invece di perdere voci. Il limite di 8 sistemi Tier III non
si applica al numero di reti esportate in modo convenzionale.

Se i log non contengono TG, i canali vengono importati senza contatto o lista RX,
con avviso esplicito: i TG vanno completati nell'editor o va usato il monitor
DMR della radio. L'opzione “Segui tutti i TG” del generatore riguarda il solo
Tier III e non abilita automaticamente il monitor sui canali convenzionali.

L'export è RX-only; TX=RX è il segnaposto richiesto dal formato, senza dedurre
uplink o autorizzazioni. Non vengono aggiunte credenziali o radio ID propri.
`selection.channelEdits[].slots` conserva gli slot scelti; `Verifica.json`
riporta `mode: conventional`, portanti, canali generati, CC, slot e sorgenti.
Gli identificatori di contatti/liste/canali/zone includono la chiave della rete:
TG uguali su reti diverse restano separati. Le scelte sopravvivono all'HTML offline.

## Fusione con un codeplug base (0.6.0)

Il riquadro **Unisci al codeplug esistente** aggiunge il codeplug generato dalle
reti selezionate alla base salvata da RadioFoundry. Il caricamento accetta
`.bin` nativi e `.yaml`/`.yml`, fino a 32 MiB. Il file è elaborato localmente
nel browser, compreso quando il rapporto viene riaperto offline.

### Base BIN

È il formato preferibile per conservare i dati nativi. Si decodifica l'immagine,
si aggiungono soltanto i record generati e si assegnano alle nuove voci numeri
liberi. Impostazioni generali, VFO, impostazioni dei modi, credenziali, record
preesistenti, database ID e byte non interpretati rimangono dalla base.
Il risultato è `DMRAnalyzer_Codeplug_unito.bin`; non viene convertito in YAML,
che non rappresenterebbe tutti questi dati. Il codec RadioFoundry viene usato
alla revisione indicata in [THIRD_PARTY.md](THIRD_PARTY.md), con licenza MIT
inclusa anche nel rapporto HTML autonomo.

Prima di procedere si controllano formato, riferimenti e round trip senza modifiche.
Una base che richiede normalizzazione viene rifiutata con l'indicazione di aprirla
e salvarla nuovamente in RadioFoundry. Non si convertono firmware o codeplug stock.
I riferimenti pendenti vengono rifiutati per evitare che un numero libero appena
assegnato cambi il significato di un riferimento preesistente.

### Base YAML

Si conservano impostazioni, radio ID, voci, tag e campi del documento di partenza.
Si cambiano gli ID delle sole aggiunte e si rimappano contatti, liste, canali,
zone e sistemi. Il risultato è `DMRAnalyzer_Codeplug_unito.yaml`. I commenti e
la formattazione possono cambiare; il parser segue il sottoinsieme YAML qdmr
supportato da RadioFoundry, senza alias/ancore o documenti multipli.

Restano i limiti del formato e dell'importatore RadioFoundry: dati non presenti
nel YAML di partenza, come alcune impostazioni native, credenziali e database ID,
non possono essere ricostruiti. Per conservarli usa il BIN. Eventuali note
sull'importazione dei campi vengono mostrate nel rapporto di fusione; i campi
non interpretati vengono comunque mantenuti nel documento YAML unito.

### Conflitti e verifica

- Nessun TG/contatto viene unificato soltanto in base al numero: può appartenere
  a una rete diversa. Le aggiunte mantengono riferimenti distinti.
- Record già presenti vengono conservati. I nomi delle nuove voci in conflitto
  ricevono un suffisso `~2`, `~3` ecc., senza cambiare quelli della base.
- Canali con parametri RX/TG già presenti vengono segnalati ma mantenuti separati;
  per non aggiungere di nuovo una rete, deselezionala nella selezione delle aggiunte.
- Un sistema con la stessa identità già presente blocca la fusione. Questa versione
  aggiunge sistemi nuovi; non aggiorna automaticamente le mappe di sistemi esistenti.
- Limiti e riferimenti sono verificati sul totale base + aggiunte. Nessuna tabella,
  lista o zona viene troncata per far entrare il file.
- I canali aggiunti sono RX-only; lo stato RX/TX dei canali preesistenti resta quello
  della base. Le impostazioni della radio e il suo ID non vengono presi dai log.

**Verifica fusione** mostra i conteggi della base, delle aggiunte e del risultato,
le rinomine e gli avvisi. **Pacchetto fusione ZIP** contiene il file unito,
`Fusione.json`, `Reti_aggiunte.json` e `LEGGIMI.txt`. La diagnostica non include
le credenziali della base. L'originale non viene modificato e non si scrive sulla
radio: apri il risultato in RadioFoundry con **Open File** per controllarlo.

La base caricata non viene salvata in JSON, nel rapporto HTML o nel suo ZIP.
Dopo una riapertura devi sceglierla di nuovo. Il pacchetto di fusione, invece,
contiene il codeplug unito e quindi i dati preesistenti che hai scelto di conservarvi.

### Ricostruzione e test di sviluppo

Il runtime è già distribuito e non richiede Node/npm all'utente finale. Per
ricostruirlo usa `python scripts/build_merge_runtime.py /path/to/RadioFoundry`
con il checkout alla revisione fissata. La CI verifica che il bundle ricostruito
sia identico a quello incluso. I test di fusione si eseguono con
`RADIOFOUNDRY_ROOT=/path/to/RadioFoundry node --test tests/merge.test.cjs`.
Tutte le basi e le credenziali nei test sono sintetiche.

## Integrazione e campi modificabili (0.7.0)

1. Analizza i log e seleziona la rete da aggiungere. Il nome proposto è quello
   rilevato; quando il protocollo espone solo MODEL/NET, usa ad esempio `TINY NET 1`.
   Il programma non inventa il nome del gestore dai nomi dei file. Il nome è
   modificabile e viene adattato ai 16 byte UTF-8 del formato, senza cambiare
   l’identità usata per associare canali, TG e sistema.
2. Per ogni riga completa LCN, RX, **TX**, CC e ruolo **Controllo/Traffico**.
   Controllo equivale alla spunta nell’editor RadioFoundry. Il ruolo non dipende
   dal numero LCN e non rappresenta TS1/TS2. Cambiare ruolo non trasforma una
   frequenza prevista in una frequenza ricevuta. Le correzioni restano separate
   dalle evidenze originali nel profilo e nel rapporto di verifica.
3. Seleziona i soli LCN da integrare. Una riga selezionata ma incompleta blocca
   l’export; non viene omessa silenziosamente. Frequenze e LCN provvisori richiedono
   l’opzione esplicita. Un sistema richiede almeno un controllo, almeno un
   controllo programmato; tutti i controlli selezionati sono salvati. La tabella completa ammette oltre otto righe nel formato,
   con avviso separato sul caricamento firmware. Le righe duplicate dello stesso LCN devono concordare
   su ruolo, RX, TX e CC.
4. Verifica gli identificativi: i TG diventano GroupCall; solo 16777215 diventa
   AllCall. Le All Call locali/di zona/personalizzate restano GroupCall con il
   numero effettivo. Gli ID individuali sono contatti PrivateCall opzionali,
   mai membri delle TGL né ID proprio della radio. Destinazioni incerte e indirizzi
   individuali riservati restano nella diagnostica.
5. I TG presenti soltanto in uno o due FLC decoder non verificati restano nel
   censimento, ma sono esclusi dall’export predefinito. Puoi includerli con
   **Includi ID/TG da sole evidenze decoder non confermate**. Un evento strutturato
   o un indirizzo grezzo con CRC16 valido è indicato separatamente da un FLC ripetuto;
   nessuna delle soglie prova l’effettiva compatibilità della radio sulla rete.
6. Carica la base BIN, verifica la fusione e scarica **Pacchetto fusione ZIP**.
   Questo ZIP si apre direttamente con **Open File** nel Codeplug Editor:
   contiene il BIN unito e un manifest `rfoundry-backup/1` con SHA-256. È
   un’immagine di codeplug modificata, non un backup fisico completo; non usare
   il ripristino firmware del flasher. Per una base YAML, estrai e apri il YAML unito.
7. **Istruzioni manuali Markdown** genera un file separato con identità, nome,
   LCN, spunte controllo, RX/TX, CC, TG, liste e zone della selezione corrente.
   Il file è incluso anche nei pacchetti codeplug e fusione.

La fusione controlla anche che i sistemi Tier III rimangano nei primi otto slot
eseguibili dal firmware. Dopo l’encoding BIN, rilegge il risultato e verifica
conteggi, record preesistenti per numero/slot, impostazioni, VFO e intestazione
IDDB. Se cambia un record della base o si supera un limite, non produce un file.
L’immagine originale, comprese le aree non modificate e i dati successivi al
codeplug, rimane la base della scrittura.

La flag **Segui tutti i TG** è globale al sistema: se attiva, prevale sulle liste
TG dei singoli canali. Deselezionala per usare le liste come filtro. Il canale
`ALL` è un monitor di sistema e non un nuovo contatto AllCall. La flag All Call
si attiva automaticamente soltanto se 16777215 è tra i gruppi selezionati.

## Canali ricostruiti, manuali e Tier II (0.8.0)

Il riconoscimento del Tier III può usare SLC con CRC8 verificato. Le frequenze di
controllo e quelle di traffico sono distinte: ricevere un sito su un canale voce
non trasforma quel canale nel suo controllo. Il ruolo e i numeri ricostruiti sono
modificabili nell’editor mantenendo i dati originali.

Gli annunci Motorola RAS, privi di verifica CRC16 standard, sono correlati a
identità SLC coerenti e ripetuti. I relativi LCN richiedono revisione. Anche un
LCN calcolato dall’inversione del piano rimane candidato quando RX è ricevuta.
Una frequenza interpolata ma non ricevuta rimane [P]. Il piano usa soltanto un
fit lineare esatto di ancore coerenti; nessuna regressione approssimata.

**Aggiungi canale** crea una riga manuale nel sito scelto. Compila LCN (necessario
solo per Tier III), RX, TX, CC e ruolo, poi seleziona la riga. Sono ammesse fino a
128 righe manuali di lavoro per rete; l’export continua a imporre tutti i limiti
del formato RadioFoundry e segnala separatamente le otto mappature esplicite
caricate dal firmware corrente. La tabella completa non è limitata a otto LCN.

**Calcola RX mancanti** usa primo LCN, RX base e passo per riempire solo i campi
vuoti; RX già compilate non sono sovrascritte. TX vuote/ancora uguali alla precedente
RX seguono la RX come segnaposto. Revisiona le righe e abilita l’opzione dei dati
provvisori prima di esportarle. Il piano manuale non modifica le evidenze dei log.
Righe aggiunte e piano applicato sono conservati nel rapporto HTML offline e nel
JSON di selezione, ma il codeplug base deve essere ricaricato dopo la riapertura.

Le portanti **DMR convenzionale / Tier II candidate** non hanno un NET o un SITE
trunk assegnato. Il sito locale 0 è solo un riferimento interno. Generano canali
convenzionali RX-only per TS1/TS2 con contatti/TGL/zone del proprio gruppo, senza
creare un sistema Tier III. Due portanti con lo stesso TG rimangono separate.
Capacity Plus e Connect Plus mantengono il proprio export convenzionale senza
promettere un inseguimento trunk proprietario. La classificazione non sostituisce
un collaudo via radio e non configura autenticazione, chiavi o accesso trasmittente.

Le catture della stessa frequenza con CC diversi mantengono gruppi e contatti
separati, anche se hanno durate diverse. Il censimento usa il contesto del file;
gli eventi senza CC su una frequenza condivisa rimangono non attribuiti se ambigui.
Una mappa manuale di controllo conserva la RX esplicita anche con una sola ancora,
senza richiedere o inventare un piano lineare.


### Evidenze e Color Code (0.8.1)

Le proposte CC della rete Tier III conservano origine, conteggi e file ricevuti
nei campi `cc_status` e `cc_evidence` del profilo. La tabella mostra “proposto”;
un conflitto tra CC forti non è risolto scegliendo il file più lungo. Una frequenza
solo prevista non riceve il CC di un’altra portante per semplice vicinanza.
Le correzioni dell’operatore restano applicabili prima dell’export e della fusione.

I TG con evidenza `ras_payload_correlated` sono proposti con i riferimenti al grant,
al payload e all’annuncio RAS della rete. Questa evidenza non converte un ID privato
in TG né abilita una trasmissione. TX rimane sempre valorizzata: se ignota, TX=RX
è soltanto il segnaposto del profilo RX-only.


## Piano fisso e profili equivalenti (0.9.0)

Il limite di otto voci riguarda la tabella caricata dal firmware, non il formato
del codeplug che ammette 256 voci di sistema complessive. Un piano fisso può
risolvere ulteriori LCN. Gli otto siti sono invece una whitelist opzionale:
lista vuota significa qualsiasi sito della stessa MODEL/NET e categoria.
Rimangono quattro controlli programmati e otto slot sistema eseguibili.

### Uso nel rapporto

1. Seleziona e verifica siti, canali e CC. Conferma i dati provvisori quando occorre.
2. Scegli **Adattamento ai limiti**: automatico, tabella compatibile firmware,
   tabella completa per l’editor (default), sistema unico con piano, oppure profili espliciti
   con passaggio manuale.
3. **Siti ammessi** resta limitato alla selezione. Apri la whitelist solo quando
   vuoi ammettere altri siti della stessa identità di rete.
4. **Verifica codeplug** mostra LCN selezionati, righe esplicite, copertura del
   piano e sistemi creati. Verifica la fusione prima di scaricare il file unito.

Il piano deve provenire da `frequency_plan` del profilo o dall’interpolazione
manuale applicata nel rapporto. La sola coincidenza numerica di due righe non
attiva una formula di nascosto. Il passo deve essere uno di quelli RadioFoundry;
la base è normalizzata al minimo LCN selezionato. L’operatore deve accettare i
valori provvisori: un piano esatto non è una verifica RF del canale previsto.

RadioFoundry memorizza la base **MS TX**, non la RX. Il generatore conserva il
segno dello split e controlla che ogni riga coperta riproduca esattamente RX e TX.
Nel YAML le frequenze del piano hanno unità MHz esplicite: numeri in Hz senza
unità verrebbero interpretati come MHz dall’importatore. Split zero e TX=RX sono
soltanto segnaposto quando l’uplink non è noto; sistemi e canali restano RX-only.

Il lookup fisso eredita il CC del controllo attivo (`T3_CC_ANY`). Per coprire una
riga con la formula, tutti i controlli selezionati devono avere lo stesso CC e la
riga deve usarlo. Un CC diverso, una TX o una RX fuori dal piano resta esplicita.
I controlli non vengono mai rimossi per rientrare nel limite di quattro. Le
formule possono risolvere anche LCN non selezionati: la whitelist limita i siti,
non l’intervallo di LCN. L’apprendimento dei canali annunciati dalla rete resta
abilitato come nel profilo precedente e ha precedenza su tabella e formula.

### Suddivisione e fusione

La suddivisione mantiene MODEL, NET e categoria. Crea nomi P1, P2, ecc.; prova a
conservare un sito intero, suddividendo i siti grandi con controlli ripetuti.
Un sito senza controllo noto conserva questa limitazione: il controllo selezionato
di un altro sito non prova la sua raggiungibilità. Nessun controllo viene inventato.
Contatti e TGL vengono creati una volta per rete; i canali dei profili stanno nella
stessa zona (divisa solo oltre il limite di 80 canali per zona).

Ogni profilo destinato alla tabella del firmware deve avere almeno un controllo,
massimo quattro controlli e otto voci esplicite; la whitelist chiusa ha massimo otto siti. Se servono più di otto
sistemi in totale, inclusa la base, la generazione/fusione si ferma senza tagli.
Il roaming Tier III resta interno al profilo attivo. **Nessun roaming automatico
fra profili**, nessuna scansione trunk aggiunta dal codeplug.

Il risultato include `merge_options.allowSystemPartitions`; l’interfaccia lo
passa alla fusione. Solo le identità Tier III ripetute fra le nuove aggiunte sono
ammesse con questa opzione. Una stessa identità già nella base resta bloccata,
senza sovrascritture. Il validatore RadioFoundry può segnalare `mode_same_identity`
come avviso sui profili equivalenti; è atteso e viene riportato in `Fusione.json`.
La rilettura BIN conserva record, riferimenti e impostazioni preesistenti.

`Verifica.json` conserva le righe selezionate e, per profilo, `entries`, `covered`,
`fixedPlan` e `planEvidence`. La guida Markdown separata indica le impostazioni del
piano, i canali da inserire esplicitamente e quelli già coperti dalla formula.
Strategia e politica dei siti sopravvivono al salvataggio HTML offline; il codeplug
base deve essere ricaricato, perché non viene incorporato nel rapporto.

Riferimenti di formato:
- [Piano e precedenza delle sorgenti](https://github.com/RadioFoundry/RadioFoundry/blob/main/core/dmr/trunk/t3_plan.h)
- [Lookup TX/RX](https://github.com/RadioFoundry/RadioFoundry/blob/main/core/dmr/trunk/t3_plan.c)
- [Codeplug Tier III](https://github.com/RadioFoundry/RadioFoundry/blob/main/docs/spec/dmr-trunking-codeplug.md)

## Tabella completa e campi sempre espliciti (0.10.0)

Scegli **Tutti gli LCN in un unico sistema (formato editor)** per conservare ogni
riga selezionata in una rete sola. Non applica il blocco di otto LCN del vecchio
export e non crea subnet. La fusione BIN/YAML conserva anche le voci successive
all’ottava; conta tutte le voci della base e delle aggiunte contro la capacità
complessiva di 256, prima di chiamare il codec che altrimenti potrebbe troncarle.
Controlli, whitelist, identità, RX/TX e CC continuano a essere verificati.

`runtime_table_complete` indica solo se le tabelle esplicite rientrano nella RAM
del firmware attuale: non certifica ricezione, copertura o risoluzione via piano.
`runtime_table.loaded_lcns` e `stored_only_lcns` nel rapporto, e `runtime_tables`
con gli stessi elenchi e origine base/aggiunta in `Fusione.json`, rendono visibili
le voci caricate e quelle soltanto memorizzate oltre l’ottava. Il messaggio
**valido per editor** distingue il salvataggio dalla funzionalità sulla radio.
La strategia automatica resta disponibile per produrre piano o profili adatti
alla tabella del firmware corrente. La whitelist di otto siti resta facoltativa:
non va sostituita con subnet quando si vuole semplicemente ammettere altri siti.

Le quattro opzioni `allCalls`, `emergencyAny`, `followAll`, `privateCalls` sono
scritte come booleani in ogni sistema Tier III. Il default è true per tutte;
`followAll` rispetta la casella generale **Segui tutti i TG della rete**, le altre
hanno caselle per rete. L’API accetta `choice.calls` con i medesimi nomi. Non sono
prove di chiamate osservate e non creano contatti falsi: una ricezione All Call
abilitata non inventa un contatto 16777215; le chiamate private ricevute non
trasformano gli ID individuali in TG o in membri delle TGL.

Il piano esporta sempre `planBaseHz`, `planFirstLcn`, `planSep`, `planSplitHz`,
`planTxLow`, `planNoLearn`. Se un piano RX è acquisito/manuale e accettato,
base TX e split si ricavano dalle coppie RX/TX selezionate; restano esplicite le
righe che non combaciano. Il piano è incluso anche nella tabella completa o
nella tabella piccola, senza togliere le relative righe. Senza piano valido:
base/primo LCN/passo/split sono 0, verso e blocco apprendimento false; RadioFoundry
mostra la frequenza iniziale vuota, cioè piano assente. `planSep=0` è il codice
di 5 kHz, ma rimane inattivo con base zero. `choice.planNoLearn=true` è consentito
solo con piano applicato. L’apprendimento dell’identità `learnSystem` è un campo
diverso e resta disabilitato. La guida Markdown e l’anteprima mostrano tutte le
opzioni e i parametri di piano con unità e TX sempre presenti.

[Verifica dei limiti e fonti ufficiali](RADIOFOUNDRY_LIMITS.md).

Le 256 voci sono un massimo nominale di chiavi. Sistemi, LCN, tag dei canali e
altre impostazioni condividono un settore di 4 KiB (4080 byte utili con header
attuale): il limite in byte può essere raggiunto prima. La verifica del codec
blocca `settings_area_full` anche prima del download senza base, e ricontrolla
lo spazio complessivo durante la fusione.

## Controlli completi e catalogo trunk MOTOTRBO (0.11.0)

`full` è il default UI e API. Non blocca più di quattro controlli e non forza
profili: tutte le spunte restano nella stessa rete entro i limiti di spazio.
`explicit` conserva il percorso storico della tabella piccola; `auto`, `plan` e
`split` sono adattamenti volontari alla RAM del firmware e possono distribuire
quattro controlli per profilo. Il limite di quattro non è una restrizione del
formato né della fusione, che accetta anche YAML esterni con più controlli.

`runtime_controls_complete` e `runtime_compatible` distinguono la ricerca del
firmware dalle voci salvate. Ogni `runtime_table`/`runtime_tables` indica
`loaded_control_lcns` e `stored_only_control_lcns`: solo i primi quattro controlli
**nelle prime otto mappature**, rispettando l’ordine del codeplug, sono caricati.
Un quinto controllo conserva il flag ma produce un avviso, anche con meno di
otto righe. RadioFoundry espone lo stesso limite come warning `t3_ctrl_extra`.
La guida manuale non impone più di rimuovere controlli o inventare subnet.

Le famiglie MOTOTRBO sono reti trunk nel modello, indipendentemente dal formato
di esportazione disponibile. Il profilo server indica `network_kind`,
`native_radiofoundry_trunk` e `channel_numbering`. `trunk_networks` nella verifica
e `Trunk_Networks.json` (schema `dmranalyzer.trunk-catalog.v1`) contengono reti
Tier III/Capacity Max, Capacity Plus e Connect Plus in un solo catalogo. Include
solo i canali selezionati, con correzioni e sorgenti; siti/neighbor rimangono
provenienza acquisita. TG e ID individuali restano distinti; solo TG nelle liste.
Una rete Capacity Plus senza NET trasmesso resta un gruppo di cattura, non riceve
un identificativo radio inventato. LSN e LPCN non vengono equiparati.

Il target dichiara `native_trunk_supported` ed `export_mode`. Capacity Max mantiene
il sistema Tier III nativo. Per Capacity Plus/Connect Plus il codice ufficiale
RadioFoundry non registra un tipo nativo: il percorso RF è ancora
`fixed_channel_fallback`, con zone, frequenze e TG/TGL. Il catalogo conserva la
rete trunk per un adattatore futuro ma **non è apribile come sistema trunk RF**.
Implementare l’inseguimento di queste famiglie richiede modifiche al firmware e
al formato/codec RadioFoundry; rinominarle Tier III non lo abilita.

### Numerazione Motorola conservata (0.11.1)

Le colonne modificabili e `entries.channel` sono **LCN di portante**. Per Capacity
Plus e Connect Plus, `native_numbering=LSN` indica i dati originali separati in
`entries.native_channels`: LSN, timeslot, LCN osservato, ruolo e provenienza.
Due LSN sulla stessa portante vengono mantenuti entrambi. Cambiare il LCN manuale
non riscrive l’LSN acquisito né il suo slot. `fallback_slots` indica solo gli slot
scelti per i canali fissi RF, non quelli osservati dalla segnalazione trunk.
La frequenza di cattura Capacity Plus ha ruolo `reference`, non viene dichiarata
rest channel senza evidenza. I ruoli rest/traffic della segnalazione restano
conservati con i rispettivi LSN. Il dettaglio delle righe mostra questi dati.
