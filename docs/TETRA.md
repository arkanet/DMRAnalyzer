# TETRA V+D nei log SDRTrunk

Dalla 0.12.0 DMRAnalyzer riconosce automaticamente i log testuali TETRA insieme
ai log DMR, anche nello stesso archivio. Il supporto riguarda la segnalazione
V+D resa in testo da SDRTrunk: non è un demodulatore, un decoder DMO/TEDS o
un interprete di payload protetti.

## Identità e ricostruzione

| Campo | Provenienza | Significato usato dal programma |
| --- | --- | --- |
| MCC, MNC | SYNC ripetute | Identità della rete TETRA, distinta da MODEL/NET DMR |
| CC | SYNC | Color Code a 6 bit, da 0 a 63; non limitato ai 16 codici DMR |
| LA | SYSINFO / annuncio Neighbor | Location Area, non Site ID globale |
| Portante principale | SYSINFO | Numero di portante TETRA, non LCN DMR |
| CELL Neighbor | D-NWRK-BROADCAST | Indice locale alla cella sorgente, da 1 a 31 |
| Servizi | SYSINFO | Capacità e requisiti annunciati, non misura di utilizzo |
| ISSI, GSSI, SSI | Etichette del logger in chiaro | Radio, gruppo oppure indirizzo senza tipo |

Il programma richiede almeno tre SYNC coerenti e tre SYSINFO dello stesso
contesto nel file per attribuire una cella completa. Il contesto deve essere
recente (30 secondi e massimo 4096 righe); una perdita di sincronismo lo azzera.
Una singola SYNC discordante non crea una rete.

Celle con frequenza o numero di portante uguale ma LA diversa restano distinte.
La chiave conserva MCC/MNC, LA, portante/frequenza e CC se disponibile.
L'indice numerico `site` nel JSON è un riferimento interno per grafo e filtri:
**non è un Site ID trasmesso**. Le viste mostrano LA e portante. Non si presume
che una LA corrisponda sempre a una sola stazione fisica.

Con sole SYNC ripetute viene mantenuto un nodo con MCC/MNC/CC e frequenza di
cattura, lasciando LA e portante sconosciute. Nessuna associazione a un Neighbor
viene creata dal solo CC o dalla sola frequenza. Gli annunci sono diretti:
non vengono aggiunti archi reciproci per ipotesi.

## Frequenze e tag

La formula di canalizzazione V+D è:

```
RX Hz = riferimento della banda + numero portante × 25000 + offset
```

Il riferimento è un multiplo di 100 MHz; gli offset sono 0, +6250, -6250 e
+12500 Hz. Banda e offset vengono ricostruiti soltanto quando la frequenza
SYSINFO stampata dal logger fornisce una soluzione esatta e unica.

Se il Neighbor include una frequenza esplicita, questa viene conservata.
Altrimenti il programma usa banda/offset della sorgente, coerentemente con
l'ereditarietà prevista quando l'estensione non è presente. **Il testo del
logger non prova che l'estensione fosse assente in aria**: questa traduzione
resta condizionata e la sua origine è indicata per ogni arco.

- `[R]`: identità ricevuta in modo ripetuto e frequenza di cattura corrispondente.
- `[P]`: frequenza calcolata per un Neighbor, senza ricezione della stessa
  identità di cella. Ricevere un'altra LA sulla stessa frequenza non basta.
- `[U]`: dati insufficienti per tradurre la portante.

Le frequenze TX non vengono dedotte dal solo downlink: servono anche dati
sul duplex. Le opzioni di piano manuale LCN della pagina di caricamento
rimangono dedicate al DMR.

## Integrità ed evidenze

`PASSED` è lo stato dichiarato da SDRTrunk. Il formato di esempio non include
i blocchi TETRA originali necessari per ricalcolare il CRC. Il programma non
applica il CRC16 CSBK del DMR ai messaggi TETRA. Nel JSON questi record hanno
integrità `logger_passed_crc_not_recomputed`; il totale CRC DMR non aumenta.

Le ripetizioni corroborano il contesto, senza certificare ogni campo o rendere
la topologia una mappa fisica. Righe FAILED/CRC ERROR, contesti scaduti e campi
fuori intervallo restano esclusi e contati nella diagnostica. File e numeri
di riga consentono di risalire alle evidenze. Gli eventi CSV non provano la
topologia; sono associati alla rete/cella solo se la frequenza di cattura ha
un unico contesto osservato nell'intero input. Altrimenti restano non attribuiti
nella diagnostica, senza duplicazione in reti diverse.

ISSI/GSSI sono classificati soltanto quando il logger fornisce il tipo.
SSI senza tipo resta una destinazione incerta. Gli indirizzi MAC marcati
cifrati non vengono censiti: possono essere valori non utilizzabili come
identità. L'indirizzo broadcast 0xFFFFFF non diventa una All Call DMR.
Le righe di eventi con lo stesso EVENT_ID possono aggiornare la durata:
il rapporto distingue righe e ID evento distinti per file. Questi ultimi
non sono un conteggio globale deduplicato delle chiamate.

## Rapporto ed esportazione

Il rapporto HTML autonomo comprende selezione rete, grafo, matrice Neighbor,
filtri, servizi SYSINFO, conteggi della segnalazione/eventi e censimento
identificativi in modalità ALL o per cella. Lo ZIP contiene:

- `Rete.txt`: struttura completa con rientri, origine delle frequenze ed evidenze;
- `TETRA_Celle.csv`: MCC/MNC, LA, portante, RX, CC, servizi, conteggi;
- `TETRA_Neighbor.csv`: sorgente/destinazione, CELL locale, RX, tag e provenienza;
- `TETRA_Eventi.csv`: conteggi degli eventi attribuiti;
- CSV degli identificativi, profilo JSON ed evidenze JSON;
- report HTML consultabile offline.

I CSV DMR Siti/Neighbor/Canali rimangono dedicati al DMR; per TETRA usare i
CSV dedicati. I profili JSON TETRA sono esportabili, ma il target codeplug
RadioFoundry DMR non supporta TETRA. Non viene prodotta una falsa rete Tier III
o un ripiego di canali DMR per TETRA.

Il pulsante **Esempio TETRA** genera solo log sintetici. I log degli utenti
non sono inclusi nel repository o nelle release.

## Riferimenti normativi consultati

Le seguenti edizioni sono i riferimenti puntuali delle formule e dei campi
implementati, senza dichiarare una conformità completa o una copertura di
tutte le estensioni delle revisioni più recenti:

- [ETSI TS 100 392-15 V1.5.1](https://www.etsi.org/deliver/etsi_ts/100300_100399/10039215/01.05.01_60/ts_10039215v010501p.pdf),
  sezione 4: frequenze, offset e distinzione tra numero portante e canale.
- [ETSI EN 300 392-2 V2.3.2](https://www.etsi.org/deliver/etsi_en/300300_300399/30039202/02.03.02_60/en_30039202v020302p.pdf),
  18.5.3: CELL locale; 18.5.17: informazioni Neighbor ed ereditarietà dei campi;
  21.4.4.1: SYSINFO e portante principale.
