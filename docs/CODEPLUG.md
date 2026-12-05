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
- Per sistema: massimo 4 controlli, 8 canali totali e 8 siti in whitelist.
- Massimo 1024 contatti, 76 liste RX, 32 membri per lista, 1024 canali utente,
  68 zone e 80 canali per zona.
- Un LCN associato a frequenze o CC diversi nella stessa rete blocca l'export:
  seleziona un sottoinsieme coerente. Non si trasformano silenziosamente i siti
  in sistemi separati per aggirare il problema.
- Nessun troncamento automatico: un limite superato è un errore esplicito.
- I TG sono distribuiti su liste da 32; non si aggiungono radio privati alle liste.
- Dati non attribuiti, reti solo dichiarate, Capacity Plus e Connect Plus restano
  consultabili nel JSON ma non vengono convertiti in falsi sistemi Tier III.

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
voci di sistema restano zero. Il canale base RX-only usa RX anche nel campo TX
richiesto dall'importer: è un segnaposto senza significato di uplink.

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
