# DMRAnalyzer 0.4.3

Interfaccia ed esportazione coerenti con il protocollo analizzato.

- PAR e categoria A/B visibili soltanto per Tier III; rimossi da Capacity Plus,
  Connect Plus e inventari senza identità Tier III verificata.
- Capacity Plus mostra la portante ricevuta senza chiamarla controllo Tier III.
- Messaggi distinti per protocollo non supportato, topologia non verificata e
  dati incompleti: le modifiche manuali non cambiano la famiglia di protocollo.
- Compatibilità mostrata prima dell'export; YAML disabilitato se la selezione
  include reti non supportate, senza scartarle automaticamente.
- JSON e ZIP dei profili sempre disponibili, con correzioni manuali, selezioni,
  diagnostica e istruzioni coerenti anche quando non viene generato un YAML.
- Verifiche automatiche su selezioni miste, dati mancanti, famiglie MOTOTRBO,
  profili JSON/ZIP, riapertura HTML offline e importazione RadioFoundry.
