# RadioFoundry merge runtime

`dmranalyzer/web/merge-runtime.js` include i codec e il parser/emettitore YAML
RadioFoundry sotto licenza MIT. Il testo completo della licenza è incluso anche
nel bundle, quindi accompagna i rapporti HTML autonomi.

- Fonte: https://github.com/RadioFoundry/RadioFoundry
- Revisione: `72242ab0cea6bb463863e0fa5aa0bb4f8187b548`
- Adattatore DMRAnalyzer: `scripts/merge/entry.js`
- Build: `python scripts/build_merge_runtime.py /path/to/RadioFoundry`
- Bundler di sviluppo: esbuild `0.25.12`, con licenze inline, target ES2020.
- Il programma distribuito e i rapporti HTML non richiedono Node/npm né rete.

Il codec ufficiale viene usato per conservare l'immagine BIN nativa, assegnare
numeri liberi, validare e rileggere il risultato. L'analizzatore dei log e il
generatore delle reti rimangono implementazioni indipendenti.

## Licenza RadioFoundry

```text
MIT License

Copyright (c) 2026 The RadioFoundry Authors (see AUTHORS)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Adattatore memorie M17Forge

La codifica dei record TETRA di DMRAnalyzer è implementata dal formato documentato
in M17Forge (`docs/spec/tetra.md`, Memories), revisione
`3e383b9e04e423e4b1b18edf9c8d66117c0fd8e0`. Non incorpora file del ricevitore,
il modulo GPL `tetra.js` o le tabelle vocali ETSI. Il modulo M17Forge è caricato
solo da una checkout esterna nei test di interoperabilità, non nel bundle
distribuito. La scrittura del contenitore KV riutilizza il codec MIT RadioFoundry
con i suoi avvisi di licenza, già incluso nel runtime.
