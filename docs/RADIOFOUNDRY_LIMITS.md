# RadioFoundry: siti, LCN e limiti distinti

Verifica sui sorgenti ufficiali del 8 dicembre 2026, revisione `a4b7d594fcb15f3c8d8ff6f99311c251f1bcf783`.
Il codec incluso resta fissato alla revisione indicata in THIRD_PARTY.md;
i limiti qui descritti sono presenti anche nella versione corrente verificata.

| Elemento | Limite | Significato |
| --- | --- | --- |
| Whitelist Site | 8 oppure lista vuota | Filtro di autorizzazione dei siti della stessa rete/categoria, usato anche nella scelta iniziale. Vuoto ammette qualsiasi sito compatibile. |
| LCN nel formato editor | 256 voci nominali complessive | Soggette anche allo spazio condiviso di 4 KiB; non limite per rete. |
| Valore numerico LCN | 1–4094 | Intervallo identificativi; non numero massimo di righe. |
| Mappature esplicite caricate dal firmware | 8 per sistema | Le successive rimangono nel codeplug ma non entrano nella tabella RAM attuale. |
| Controlli programmati | 4 per sistema | Ricerca iniziale sui controlli memorizzati. |
| Sistemi Tier III eseguiti | Primi 8 slot | Distinto da siti e LCN. |
| Canali appresi | Fino a 64 nella cache | Può risolvere LCN ulteriori, se la rete trasmette gli annunci supportati. |
| Piano fisso | Formula | Lookup ulteriore dopo cache e tabella; non aumenta la tabella esplicita. |

## Fonti

- [Formato, 256 voci e codifica](https://github.com/RadioFoundry/RadioFoundry/blob/a4b7d594fcb15f3c8d8ff6f99311c251f1bcf783/site/static/js/codeplug/channelmodes.js#L25):
  `MODE_LIMITS.entries=256`; l’encoder limita globalmente le voci. DMRAnalyzer
  controlla la somma prima dell’encoder per evitare perdite.
- [Editor Tier III](https://github.com/RadioFoundry/RadioFoundry/blob/a4b7d594fcb15f3c8d8ff6f99311c251f1bcf783/site/static/js/codeplug/mode_t3.js): `T3_SITES=8`,
  `T3_LCN=4094`, `T3_CTRL=4`; nessun massimo di otto righe LCN per sistema nel formato.
- [Tabella firmware](https://github.com/RadioFoundry/RadioFoundry/blob/a4b7d594fcb15f3c8d8ff6f99311c251f1bcf783/core/radio/radio_trunk.h#L33): `RADIO_T3_CHANS=8`.
- [Caricamento dal codeplug](https://github.com/RadioFoundry/RadioFoundry/blob/a4b7d594fcb15f3c8d8ff6f99311c251f1bcf783/core/radio/radio_trunk_cp.c#L134):
  il ciclo si arresta a `s->nchans < RADIO_T3_CHANS`; i controlli hanno un limite separato.
- [Autorizzazione del sito](https://github.com/RadioFoundry/RadioFoundry/blob/a4b7d594fcb15f3c8d8ff6f99311c251f1bcf783/core/dmr/trunk/t3_sys.c#L64):
  `nsites=0` evita il filtro, altrimenti il Site deve comparire nella whitelist.
- [Specifica ufficiale](https://github.com/RadioFoundry/RadioFoundry/blob/a4b7d594fcb15f3c8d8ff6f99311c251f1bcf783/docs/spec/dmr-trunking-codeplug.md#L44):
  distingue whitelist vuota e tabella limitata dal firmware.
- [Lookup canali](https://github.com/RadioFoundry/RadioFoundry/blob/a4b7d594fcb15f3c8d8ff6f99311c251f1bcf783/core/dmr/trunk/t3_plan.h): cache appresa, tabella esplicita,
  piano fisso; le tre fonti non sono la stessa cosa.

La tesi «otto siti non significa otto LCN» è confermata. La tesi «otto LCN
è solo un limite del roaming» non lo è: esiste un limite indipendente nella
RAM del firmware. Salvare oltre otto LCN è valido per l’editor; seguirli in radio
richiede che siano risolti da piano, apprendimento oppure firmware modificato.
Questa release modifica DMRAnalyzer, non il firmware RadioFoundry.

Le verifiche coprono codec ufficiale, validazione, round-trip e fusione BIN/YAML,
più l’interfaccia browser. Non costituiscono un collaudo RF sulla radio.

Le 256 voci sono un massimo nominale di chiavi. Sistemi, LCN, tag dei canali e
altre impostazioni condividono un settore di 4 KiB (4080 byte utili con header
attuale): il limite in byte può essere raggiunto prima. La verifica del codec
blocca `settings_area_full` anche prima del download senza base, e ricontrolla
lo spazio complessivo durante la fusione.

[Settore impostazioni ufficiale](https://github.com/RadioFoundry/RadioFoundry/blob/a4b7d594fcb15f3c8d8ff6f99311c251f1bcf783/site/static/js/codeplug/kv.js): `KV_SIZE=0x1000`, `KV_HDR=16`.

## Controlli e MOTOTRBO: verifica 0.11.0

L’editor salva controlli oltre il quarto; `mode_t3.js` produce soltanto il warning
`t3_ctrl_extra`. DMRAnalyzer non lo tratta più come errore di export/fusione.
Il loader firmware mantiene `T3_CTRL_MAX`, distinto da `RADIO_T3_CHANS`.

Il [registro ufficiale dei tipi](https://github.com/RadioFoundry/RadioFoundry/blob/a4b7d594fcb15f3c8d8ff6f99311c251f1bcf783/site/static/js/codeplug/modes.js)
contiene Tier III, P25, NXDN e AES, senza Capacity Plus o Connect Plus.
Capacity Max è Tier III e mantiene l’export nativo con identità MODEL/NET verificata.
Capacity Plus e Connect Plus sono trunk nel catalogo DMRAnalyzer; il ripiego su
canali fissi è una limitazione del target, non una riclassificazione in Tier II.
