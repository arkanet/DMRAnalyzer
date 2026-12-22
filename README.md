# DMRAnalyzer

Analizzatore locale dei log **SDRTrunk DMR Tier III, MOTOTRBO e TETRA V+D**. Carica uno ZIP o un log,
controlla la rete e scarica il rapporto completo. L'interfaccia e i rapporti sono
in italiano; il programma usa soltanto la libreria standard di Python.

## Reti supportate

| Famiglia | Supporto |
| --- | --- |
| TETRA V+D | SYNC/SYSINFO ripetute, MCC/MNC, LA, portanti, CC a 6 bit, servizi, Neighbor e CSV dedicati |
| Hytera / Tier III standard | ALOHA e SLC verificati, Neighbor, grant e piani; profilo Hytera sperimentale |
| MOTOTRBO Capacity Max | ALOHA/SLC, RAS correlato, Neighbor ETSI/logger, Open System/Advantage |
| DMR convenzionale / Tier II candidato | Portanti locali per frequenza e CC, TG/ID, canali TS1/TS2 |
| MOTOTRBO Capacity Plus | SLC, rest channel dinamici, Neighbor, bitmap voce iniziale LSN 1–8 |
| MOTOTRBO Connect Plus | SLC Control Channel, Neighbor e Voice User con MSG grezzo |

Il riconoscimento è automatico. Per limiti, formule LSN/LCN, raggruppamento dei
siti e mappe frequenze locali: [Supporto MOTOTRBO](docs/MOTOTRBO.md).
Puoi provarlo dal pulsante **Esempio MOTOTRBO**, senza caricare log personali.

## Capacity Plus trunk sperimentale (0.14.0)

Per le reti Capacity Plus il codeplug ora offre una scelta esplicita: ripiego
RadioFoundry su canali fissi oppure **Capacity Plus nativo sperimentale** nel
formato della fork DM32-nxdn-p25. Quest'ultimo segue il rest channel su un sito,
con LCN fisici 1–8 e CC per ripetitore, contatti/TGL di gruppo 1–255 e TX disattiva.
Supporta YAML e fusione BIN/YAML mantenendo i dati della base.

Il main di Capsule+ segnalato è stato controllato e non contiene l'opzione dello
screenshot. Il target nativo richiede un firmware/editor che implementi il flag
`capPlus`: non è abilitato per RadioFoundry standard o Capsule+ main.
[Confronto, sorgenti e limiti](docs/MOTOTRBO.md#capacity-plus-nativo-sperimentale-0140).

## Codeplug TETRA M17Forge (0.13.0)

Dai log TETRA puoi generare **memorie native M17Forge** e aggiungerle a un BIN
caricato, con controllo degli slot e dello spazio impostazioni. Seleziona celle
anche di più reti, modifica nome/RX/GSSI e scarica BIN o ZIP per l'editor.
Massimo 16 memorie, 32 gruppi ciascuna; celle previste solo su scelta esplicita.
I dati preesistenti non vengono sovrascritti e la base rimane nel browser.

MCC/MNC, LA, CC e Neighbor sono conservati nel rapporto di esportazione: la memoria
non offre questi vincoli. Il YAML attuale di M17Forge non conserva TETRA: questa
fusione richiede BIN. Le tabelle vocali ETSI si caricano nel firmware con il flasher,
separatamente dal codeplug. [Formati, limiti e test](docs/TETRA.md#codeplug-m17forge-0130).

## TETRA (0.12.0)

Carica i log TETRA SDRTrunk, oppure prova **Esempio TETRA**. Il rapporto distingue
LA e portante, conserva il CELL Neighbor locale alla sorgente e non unisce celle
che riutilizzano la stessa frequenza. Grafo, matrice, struttura TXT, CSV dedicati
e censimento ISSI/GSSI/SSI sono consultabili offline.

Il PASSED del logger non viene presentato come CRC TETRA ricalcolato. Le traduzioni
Neighbor ereditano banda/offset della sorgente solo come previsione esplicita;
TX e campi non acquisiti rimangono sconosciuti. I sistemi TETRA non vengono
convertiti in codeplug DMR. Dettagli, limiti e riferimenti ETSI: [Supporto TETRA](docs/TETRA.md).

## Riconoscimento e interpolazione (0.8.0)

Il Tier III usa anche gli SLC standard con CRC8 verificato per distinguere controllo
e traffico. Con Motorola RAS, identità SLC, annunci ripetuti e messaggi correlati
restano separati dal CRC16 standard: un RAS non viene dichiarato CRC16 valido.
I grant vengono correlati a voce/dati con sorgente e destinazione coincidenti,
entro dieci secondi e su una portante con identità di traffico ricevuta.

Le ancore coerenti permettono un piano lineare esatto: le frequenze previste sono
[P], i numeri LCN ottenuti da piano/correlazione restano candidati. Non vengono
approssimati piani in conflitto né inventati controlli sulle portanti di traffico.

Nel rapporto puoi **aggiungere canali**, correggere LCN, ruolo, RX/TX e CC, oppure
usare **Calcola RX mancanti**. Le frequenze già compilate rimangono editabili
singolarmente. Righe manuali e piano applicato sopravvivono al salvataggio HTML
e sono inclusi nei profili e nella diagnostica dell’export.

Le portanti senza un’identità trunk riconosciuta sono presentate come **DMR
convenzionale / Tier II candidato**, separate per frequenza e CC. L’assenza di
segnalazione trunk in una cattura non dimostra l’architettura dell’impianto; il
programma non inventa un NET per un ripetitore convenzionale.

## Controlli senza blocchi e reti trunk MOTOTRBO (0.11.0)

L’export e la fusione conservano anche più di quattro controlli per sistema.
**Tutti gli LCN in un unico sistema (formato editor)** è ora il default: nessuna
suddivisione obbligatoria. Il firmware corrente cerca ancora quattro controlli
nelle prime otto mappature; gli altri restano salvati, con elenco e avviso separati.
La strategia automatica o i profili restano scelte volontarie per adattarsi al firmware.

Capacity Max, Capacity Plus e Connect Plus sono classificati come reti **trunk**
e dispongono dello stesso catalogo esportabile **Reti trunk JSON**. Conserva nome,
identità, siti/neighbor, numerazione originale, ruoli editabili, RX/TX/CC, TG, liste
TG e contatti. È incluso come `Trunk_Networks.json` anche nei pacchetti di fusione.
I ruoli Capacity Plus sono rest/riferimento e traffico, con numeri LSN; Connect Plus
usa controllo/traffico e LCN; Tier III/Capacity Max usa LPCN. Nessuna conversione
implicita fra slot e portanti.

**RadioFoundry attuale esegue Capacity Max tramite Tier III, ma non offre tipi trunk
nativi Capacity Plus o Connect Plus.** Per questi due protocolli il codeplug RF
continua a fornire canali fissi, zona e contatti/TGL, mentre il catalogo conserva
la rete trunk completa. Non è inseguimento trunk; non viene creata una falsa rete
Tier III. [Fonti e capacità del target](docs/RADIOFOUNDRY_LIMITS.md).

## Tabella completa, whitelist e firmware

**Tutti gli LCN in un unico sistema (formato editor)** salva tutte le mappature
selezionate senza dividerle dopo l’ottava. Il limite del formato è **256 voci di
sistema complessive nel codeplug**, inclusa la base caricata, non otto LCN per rete.
BIN, YAML e fusione conservano le voci: il controllo impedisce il troncamento oltre
la capacità effettiva del formato.

Restano due limiti diversi nel firmware RadioFoundry attuale: otto mappature
esplicite caricate per sistema e quattro controlli programmati. L’editor può
quindi salvare più voci di quelle caricate nella tabella della radio. Il rapporto
e `Fusione.json` elencano gli LCN oltre tale tabella e mostrano **valido per editor**,
senza promettere l’inseguimento radio di tutte le voci. Piano fisso e canali appresi
possono risolvere altri LCN. [Verifica nei sorgenti ufficiali](docs/RADIOFOUNDRY_LIMITS.md).

Le preferenze di ricezione **All Call, emergenze, tutti i gruppi, chiamate private**
sono sempre esportate esplicitamente; il default le abilita tutte, come nel pannello
RadioFoundry. Le prime, seconde e quarte hanno caselle per rete; tutti i gruppi usa
la casella generale. Non aggiungono TG o contatti mai osservati.

Tutti i campi del piano fisso sono presenti nell’export: base TX, primo LCN, passo,
split, verso TX/RX e blocco apprendimento. Un piano disponibile e accettato è incluso
anche con tabella completa; in assenza di piano i campi sono inattivi, senza inventare
una formula. **Non imparare i canali dal controllo** è modificabile e richiede un
piano valido. La verifica e la guida Markdown mostrano i valori effettivi.

## Piano e profili compatibili con il firmware


Nel rapporto, **Adattamento ai limiti** permette anche **Automatico: piano, poi
profili manuali**. Se un piano RX acquisito o confermato manualmente è applicabile e hai
accettato i dati provvisori, un solo sistema può risolvere più di otto LCN tramite
formula. I controlli restano espliciti; ogni CC, RX o TX incompatibile resta
un’eccezione in tabella. Non vengono eliminati canali per rientrare nel limite.

**Siti ammessi** resta su quelli selezionati. Puoi scegliere separatamente una
whitelist aperta: qualsiasi sito della stessa MODEL/NET e categoria, non qualunque
rete. Gli otto siti sono il limite della whitelist, non del numero di siti esistenti.

Se il piano non basta, il programma può creare profili della stessa rete nella
stessa zona, condividendo contatti e TGL. **Il passaggio fra profili è manuale**:
la scansione RadioFoundry salta i canali trunk e non c’è roaming automatico fra
sistemi. La fusione controlla gli otto slot eseguibili e conserva la base; una rete
già presente nella base non viene estesa o sostituita implicitamente.

## Correzioni dal confronto dei log (0.8.1)

Capacity Plus Site Status distingue segmenti iniziali/singoli da continuazioni:
queste ultime non sono bitmap voce e non creano nuovi LSN. Il Neighbor usa una
codifica dei frammenti diversa, mantenuta separata.

Un TG RAS con grant ripetuti e payload corrispondente può essere proposto anche
quando gli annunci RAS sono in un altro file della stessa rete già identificata.
Il dettaglio mostra entrambe le catture e mantiene l’etichetta di correlazione,
senza dichiarare valido il CRC16 standard. Sorgente, destinazione, tipo chiamata,
canale non ambiguo e intervallo temporale devono concordare.

I Color Code consolidano solo sorgenti attribuite alla stessa identità e frequenza.
I valori ricostruiti sono proposti; CC forti discordanti restano un conflitto da
risolvere. I totali distinguono reti, gruppi, portanti candidate e inventari.

## Export RadioFoundry

Dalla **0.5.0**, Capacity Plus e Connect Plus si importano come **canali DMR
convenzionali RX**, organizzati in una zona per rete. Un TG rilevato viene
associato come contatto; più TG formano una lista RX della stessa rete.
Ogni portante selezionata può generare TS1, TS2 o entrambi (due canali).
Non è inseguimento trunking Capacity Plus/Connect Plus: si ascoltano frequenze
fisse con CC e slot impostati. Frequenze e CC mancanti vanno completati oppure
le righe vanno deselezionate. I profili Tier III mantengono il proprio export.
Le due modalità possono convivere nello stesso YAML, mantenendo reti, TG e zone
separati. Le liste sopra 32 TG e le zone sopra 80 canali sono divise senza tagli.

## Fusione con il codeplug aperto in RadioFoundry

Nel rapporto trovi **Unisci al codeplug esistente**:

1. Salva il codeplug aperto in RadioFoundry e scegli la base **BIN nativa** oppure **YAML**.
2. Seleziona e verifica le reti da aggiungere nel riquadro codeplug.
3. Premi **Verifica fusione** per vedere base, aggiunte e totali.
4. Scarica il codeplug unito. Con una base BIN, il pacchetto fusione ZIP si apre
   direttamente con **Open File** nel Codeplug Editor RadioFoundry. Con una base
   YAML, estrai e apri il YAML unito.

La base BIN produce un BIN unito conservando immagine, impostazioni, VFO e dati
preesistenti; la base YAML produce un YAML unito conservando i dati del file.
I nuovi contatti restano distinti per rete, i numeri/riferimenti vengono assegnati
senza sostituire i record originali. Sistemi già presenti, riferimenti incoerenti
e limiti superati bloccano la fusione. I nomi delle sole aggiunte vengono rinominati
in caso di collisione. Il file base resta nel browser: non viene inviato al server
o incorporato nel rapporto HTML. Per credenziali e database ID usa la base BIN.

**Novità 0.7.0:** nome rete precompilato dall’identità rilevata e modificabile,
ruolo LCN controllo/traffico editabile, TX obbligatoria anche per le righe di
sistema (TX=RX se ignota). I TG compressi del logger non diventano contatti
duplicati; evidenze deboli, ID individuali, TG e All Call sono distinti nel
rapporto. Il pulsante **Istruzioni manuali Markdown** produce anche la guida
separata della selezione.

Dettagli e limiti: [Fusione dei codeplug](docs/CODEPLUG.md#fusione-con-un-codeplug-base-060).
Il codec nativo integrato è RadioFoundry MIT, con [attribuzione e revisione](docs/THIRD_PARTY.md).

## Identificativi per rete e sito

La versione 0.3.0 aggiunge il censimento di radio ID, TG e All Call: vista **ALL**
con identificativi unici per rete oppure filtro per **singolo sito**, ricerca,
ordinamento, paginazione ed evidenze. Le All Call personalizzate sono configurabili
per rete. I CSV dedicati e il CSV della vista sono inclusi negli export.

Anche i soli `call_events` possono produrre un censimento: i dati senza rete/sito
verificabili restano Non attribuiti, oppure possono essere associati manualmente.
Questo non crea una topologia verificata. I `decoded_messages` restano necessari
per verificare controlli, Neighbor e canalizzazione.

Guida e opzioni: [Radio ID, talkgroup e All Call](docs/IDENTIFICATIVI.md).

## Codeplug per reti selezionate

La versione 0.4.0 esporta profili di rete indipendenti dal target e un codeplug
**RadioFoundry SOLO ASCOLTO**, con selezione di una o più reti e dei relativi siti.
Sistemi, contatti, TG, liste e zone mantengono riferimenti distinti per rete.
Il controllo preliminare segnala dati mancanti, mappe provvisorie, conflitti e
limiti del firmware. K/PSN, Radio ID proprio, uplink e RoIP non sono inventati.

Il download funziona anche dal rapporto HTML offline. Include YAML, profilo JSON
selezionato e rapporto di verifica. [Guida codeplug](docs/CODEPLUG.md).

La patch 0.4.1 precompila il Color Code sul master di ogni sito e permette di
modificarlo anche per singolo LCN. Le modifiche restano negli export e nell'HTML
salvato. Le sezioni con più di 20 record usano uno scorrimento interno.

## Avvio rapido

Serve **Python 3.10 o successivo**. Scarica lo ZIP dalla pagina
[Releases](https://github.com/arkanet/DMRAnalyzer/releases), estrailo e avvia:

| Sistema | Avvio |
| --- | --- |
| macOS | `Avvia_DMRAnalyzer.command`, oppure `python3 -m dmranalyzer` dal Terminale |
| Windows | `Avvia_DMRAnalyzer.bat`, oppure `py -3 -m dmranalyzer` |
| Linux | `sh avvia.sh`, oppure `python3 -m dmranalyzer` |

Il browser apre **http://127.0.0.1:8765**. Lascia aperto il terminale durante
l'analisi; premi Ctrl+C per chiudere. Se la porta è occupata:

```bash
python3 -m dmranalyzer --port 8766
```

Non occorrono `pip install`, Node, un account o una connessione Internet.
Il server ascolta soltanto su `127.0.0.1`. I file vengono elaborati sul computer,
senza invii a servizi esterni. Gli input temporanei vengono cancellati dopo
l'analisi; gli ultimi otto rapporti rimangono disponibili finché il server è aperto.

## Caricamento e risultati

1. Seleziona un archivio ZIP con i `decoded_messages.log`, oppure un singolo log.
   I `call_events.log` alimentano anche il censimento ID/TG; non sostituiscono i
   messaggi decodificati per verificare rete e canali.
2. Scegli **Automatico**; le opzioni avanzate permettono di forzare il profilo
   standard o quello sperimentale Hytera e di inserire un piano manuale.
3. Premi **Analizza cattura**. Puoi provare l'esempio sintetico incluso prima di
   caricare una registrazione.
4. Esplora grafo, matrice degli annunci, controlli, dettaglio dei siti e integrità.

Ogni rapporto offre:

- HTML autonomo, consultabile anche offline;
- TXT con la struttura completa e i Neighbor con rientri;
- CSV dei siti, Neighbor e canali annunciati (LCN, LSN, TS, ruolo), con provenienza;
- evidenze JSON, esclusioni, conteggi CRC e blocchi protetti non interpretati;
- ZIP completo con tutti questi file.

Il grafo è **diretto**: una freccia indica che un controllo annuncia un Neighbor.
Non dimostra un collegamento fisico fra apparati, la copertura o la visibilità RF.
I siti non ricevuti non hanno Neighbor in uscita inventati. La vista grafica è
limitata a 60 nodi per volta; tabelle ed export conservano tutta la rete.

## Significato dei dati

| Indicazione | Significato |
| --- | --- |
| `[R]` | Frequenza del file ricevuto, con identità da messaggi ripetuti con CRC valido: ALOHA, SLC Motorola o Neighbor Capacity Plus |
| `[P]` | Frequenza prevista dal piano o inserita nella mappa manuale, da verificare in ricezione |
| `[U]` | Frequenza non determinata: manca un piano coerente o ci sono conflitti |
| `LCN*` | Indice ricostruito sperimentale, non ancora una numerazione LPCN confermata |

`[R]` **non certifica l'LCN**. I numeri scritti nei nomi dei file o nelle mappe
impostate dall'utente non sono una prova indipendente.

L'identità è separata per coppia **MODEL / NET**. Ogni file deve contenere almeno
tre ALOHA con CRC valido e un'identità dominante (almeno il 90%). Per le famiglie Motorola non Tier III si usano invece identità SLC o
Neighbor ripetute con CRC valido; non si inventa un NET per Capacity Plus.
I riepiloghi testuali da soli non costituiscono una rete verificata.

Il CRC CSBK viene ricalcolato sui primi dieci byte con CRC-CCITT `0x1021`, init 0,
XOR finale `0x5A5A`. Il tag `PASSED` del logger da solo non basta. Un CRC a 16 bit
non elimina tutti i falsi positivi: si controllano anche identità, ripetizione e
coerenza delle ancore. Un payload valido non certifica da solo il Color Code.

### Ricostruzione Hytera

Il profilo sperimentale confronta il campo Neighbor nativo con l'ipotesi:

```text
P2 = byte 7..9 del CSBK, numerazione da zero
indice candidato = (P2 >> 11) & 0xFFF
```

L'automatismo usa tale ipotesi soltanto se le frequenze ricevute permettono un fit
lineare esatto con passo standard positivo. Servono almeno due ancore con indici
distinti; tre o più ancore offrono un riscontro aggiuntivo, senza provare l'unicità
della numerazione. **Non c'è un piano NET12 o una lista di siti hardcoded.**

Se il piano non è ricostruibile, il programma mostra i valori annunciati e lascia
le frequenze mancanti `[U]`. Un piano manuale che contraddice un'ancora viene
rifiutato, senza sovrascrivere una frequenza ricevuta. In catture con più reti il
piano manuale richiede la chiave della rete, ad esempio `LARGE:12`.

I blocchi **PF=1** e i grant vendor non interpretati sono conservati come evidenze,
senza trasformare il loro corpo in canali di traffico. I grant standard
FID0/PF0 e i formati Motorola esplicitamente supportati entrano nella tabella dei
canali annunciati, distinti per origine; la frequenza calcolata o mappata resta `[P]`,
senza conferma automatica della correlazione RF.
Le frequenze TX non vengono dedotte.

La prerelease tratta i CSBK singoli. Header e continuazioni MBC vengono contati
fra le esclusioni, senza applicare loro la maschera CRC dei blocchi singoli o
ricostruire frequenze assolute da una sequenza incompleta.

## Uso da terminale

```bash
python3 -m dmranalyzer --analyze cattura.zip --output rapporto
```

Per un piano o un profilo manuale:

```bash
python3 -m dmranalyzer --analyze cattura.zip --options opzioni.json --output rapporto
```

Esempio di opzioni (da adattare a un piano già verificato):

```json
{
  "profile": "hytera",
  "plan_network": "LARGE:12",
  "plan": {"first_lcn": 1, "base_mhz": "410.00000", "step_khz": "12.5"}
}
```

La frequenza di ogni log viene letta dal nome SDRTrunk `_420775000_Hz`.
Per un log privo di tale dato puoi specificare `frequency_mhz` nelle opzioni o
nel modulo web. Non usare un unico valore per log che provengono da frequenze diverse.

Limiti: 128 MiB per caricamento web, 256 MiB per singolo log, 512 MiB non compressi
e 1000 log per ZIP. Gli archivi cifrati non sono supportati. Le voci ZIP non vengono
estratte sul filesystem. Un archivio annidato va prima aperto dall'utente.

## Sviluppo e verifiche

```bash
python3 -m unittest discover -s tests -v
python3 scripts/build_release.py
```

La CI esegue test, controlla la sintassi JavaScript e prepara il pacchetto. Sui
push in `main` pubblica una prerelease solo se la versione non esiste già.
Le fixture e l'esempio sono sintetici: il repository non contiene registrazioni
radio, SMS, coordinate o ID DMR personali. I log restano esclusi da Git.

La prova browser opzionale richiede Playwright e Chrome soltanto in ambiente di
sviluppo: `python scripts/browser_smoke.py --browser /percorso/chrome`. Verifica
anche i download completi e il CSV della vista, il CRC dello ZIP, l'HTML offline e l'assenza di overflow
orizzontale a 390 px. Non sono dipendenze necessarie per usare DMRAnalyzer.

## Riferimenti

- [ETSI TS 102 361-4](https://www.etsi.org/deliver/etsi_ts/102300_102399/10236104/01.03.01_60/ts_10236104v010301p.pdf): protocollo Tier III e piani di canale.
- [SDRTrunk](https://github.com/DSheirer/sdrtrunk): formato dei log e messaggi decodificati.
- [DSD-FME](https://github.com/lwvmobile/dsd-fme): riscontro sulla separazione dei CSBK protetti dalla decodifica ordinaria.

Implementazione indipendente distribuita con licenza MIT. Le interpretazioni di
estensioni vendor non documentate sono indicate come sperimentali.

### Correzioni manuali (0.4.2)

Nel codeplug sono modificabili LCN, RX MHz e Color Code di ogni riga, anche
quando il dato manca. Ogni canale ha una casella di inclusione; la casella del
master agisce anche sulle righe di traffico del sito. Le modifiche restano
separate dalle evidenze e vengono conservate in JSON, verifica e HTML offline.
Il selettore PAR include 00, 01, 10 e 11; la categoria della radio rimane A/B.
I profili Capacity Plus e Connect Plus sono modificabili in JSON, senza essere
trasformati in Tier III per l'export RadioFoundry.

La patch 0.4.3 distingue i limiti del protocollo dai dati mancanti: PAR/categoria
solo per Tier III, compatibilità visibile prima dell'export e ZIP dei profili
con diagnostica esplicita quando il YAML RadioFoundry non è disponibile.

Le 256 voci sono un massimo nominale di chiavi. Sistemi, LCN, tag dei canali e
altre impostazioni condividono un settore di 4 KiB (4080 byte utili con header
attuale): il limite in byte può essere raggiunto prima. La verifica del codec
blocca `settings_area_full` anche prima del download senza base, e ricontrolla
lo spazio complessivo durante la fusione.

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
