# DMRAnalyzer 0.3.0

Censimento di radio ID, talkgroup e All Call per rete, con vista ALL e per sito.

- Identificativi unici per rete; namespace radio/TG distinti e destinazioni incerte separate.
- Ricerca decimale/hex/etichetta, filtri, ordinamento, paginazione e dettaglio delle fonti.
- All Call standard di sistema e, nel Tier III, di zona/sito; All Call personalizzate per rete.
- Ingestione call_events, grant CSBK supportati e FLC PASSED con integrità esplicita.
- Deduplica degli aggiornamenti EVENT_ID per file; conteggi distinti dalle chiamate effettive.
- Censimento anche per archivi di soli eventi, senza inventare topologia: gruppo Non attribuiti
  oppure associazioni manuali file/rete/sito, conservate come dichiarazioni dell'utente.
- Nuovi Radio_ID.csv, Talkgroup.csv e Destinazioni.csv, TXT con rientri, evidenze JSON e ZIP aggiornati.
- CSV della vista filtrata, utilizzabile anche nel rapporto HTML offline.
- Demo estesa e test delle viste ALL/sito, All Call personalizzate, Unicode e paginazione.

La verifica della topologia conserva i requisiti CRC/identità delle versioni precedenti.
I campi TG compressi Advantage non vengono interpretati come indirizzi completi.
Dettagli e limiti in docs/IDENTIFICATIVI.md.
