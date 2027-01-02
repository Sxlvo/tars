# Test Plan di TARS

**Progetto**: TARS, estensione per Visual Studio Code  
**Autori**: Salvatore Lepore, Salvador Davide Passarelli  
**Redazione**: 26 dicembre 2026  
**Stato**: bozza da revisionare

> Questo piano è stato scritto a fine progetto. Raccoglie in un solo documento la strategia che risulta dalle specifiche, dai verbali e dalle suite nel repository. Durante il lavoro la strategia era distribuita tra questi file e le issue [#4](https://github.com/Sxlvo/tars/issues/4) e [#7](https://github.com/Sxlvo/tars/issues/7). Il criterio di adeguatezza e i criteri di sospensione e uscita sono stati formulati in questa stesura.

Il piano stabilisce come si prova TARS. I singoli casi sono nelle specifiche [before change](before-change-test-specification.md) e [after change](after-change-test-specification.md).

## 1. Obiettivi

1. Fissare il comportamento del sistema originale, difetti compresi, prima di modificarlo.
2. Verificare che ogni Change Request soddisfi i propri criteri di accettazione.
3. Verificare che le parti non modificate continuino a funzionare.

## 2. Ambito

| Incluso | Escluso | Motivo dell'esclusione |
| --- | --- | --- |
| Build, analisi statica e registrazione dei comandi | Qualità linguistica delle spiegazioni | Dipende dal modello, non dalle modifiche |
| Configurazione, factory, planner e grafo | Prestazioni e carico | Nessuna CR pone requisiti di questo tipo |
| Explain Code, cache e decorazioni | Accuratezza della ricerca RAG | Il RAG non è modificato dalle CR |
| Statistiche, costi e dashboard | Corrispondenza con la fattura del fornitore | La CR3 richiede una stima |

## 3. Livelli e tecniche

| Livello | Cosa si prova | Come |
| --- | --- | --- |
| Unità | Factory, funzioni di utilità, tariffe e aggregazione dei token | `node:test`, senza rete |
| Integrazione | Explain Code, planner, configurazione, statistiche e dashboard insieme | `node:test` con VS Code e risposte HTTP simulati |
| Sistema | Il flusso con modelli reali | Script end-to-end e prova manuale nell'Extension Development Host |
| Regressione | Ciò che le CR non dovevano cambiare | Vedi la sezione 5 |

I casi sono derivati soprattutto dai requisiti (**black-box**). Per ogni ingresso si scelgono valori validi, non validi e di confine: per esempio URL assente, malformato o con protocollo `ftp`, token positivi, pari a zero o mancanti, 55 scritture su un limite di 50.

Alcuni casi nascono dalla struttura del codice (**white-box**): il ripiego del planner per i modelli locali, i percorsi d'errore e la topologia del grafo.

## 4. Criterio di adeguatezza

La suite è adeguata quando **ogni criterio di accettazione delle CR è coperto da almeno un caso di test** e ogni difetto della baseline che una CR deve risolvere ha un caso che ne verifica la correzione.

| Criterio di accettazione | Casi |
| --- | --- |
| **CR1** Il planner non crea `ChatOpenAI`; creazione centralizzata | `TC-CR1-01` |
| **CR1** Funzionalità esistenti invariate | `TC-CR1-02`, `TC-CR1-03`, `TC-INT-01..08` |
| **CR2** Connessione a un server locale compatibile | `TC-CR2-01`, `TC-CR2-02`, `TC-CR2-04`, `TC-CR2-09` |
| **CR2** Endpoint e modello configurabili | `TC-CFG-01..03`, `TC-CR2-03` |
| **CR2** OpenAI resta disponibile | `TC-CR1-02`, `TC-CR2-05`, `TC-E2E-01` |
| **CR2** Gestione degli errori | `TC-CR2-03`, `TC-CR2-06`, `TC-CR2-07`, `TC-CR2-08` |
| **CR3** Accesso dalla Command Palette | `TC-VSC-02`, `TC-CR3-01` |
| **CR3** Esito, durata, modello e uso della cache | `TC-CR3-03`, `TC-CR3-04` |
| **CR3** Ultime 50 richieste, persistenza e azzeramento | `TC-CR3-08` |
| **CR3** Token registrati e rappresentati; zero distinto da mancante | `TC-CR3-02`, `TC-CR3-06` |
| **CR3** Costi, tariffe e totali parziali | `TC-CR3-05` |
| **CR3** La cache non aggiunge chiamate o consumi | `TC-CR3-04` |
| **CR3** Spiegazioni inalterate; nessun dato sensibile salvato | `TC-CR3-07`, `TC-CR3-09` |

### Copertura del codice

La copertura è una misura di controllo, non una soglia fissata in anticipo. Misurata il 26 dicembre 2026 sul commit `9e99cee`, con le cinque suite di `npm test`:

| | Istruzioni per riga | Rami | Funzioni |
| --- | ---: | ---: | ---: |
| Totale dei file caricati | 89,30% | 81,18% | 71,32% |
| `explainCodeCommand.js` | 96,31% | 92,22% | 85,71% |
| `usageDashboardCommand.js` | 96,46% | 71,29% | 95,24% |
| `usageTracker.js` | 94,06% | 83,46% | 93,33% |
| `pricing.js` | 100% | 97,30% | 100% |
| `llmFactory.js` | 73,13% | 94,44% | 80,00% |
| `agent.js` | 72,16% | 62,26% | 71,43% |

In `agent.js` e `llmFactory.js` parte del codice scoperto è inattivo: il ciclo di critica e la vecchia inizializzazione di Ollama. Il totale non comprende `cache.js` e `constructsRetriever.js`, che le suite sostituiscono con versioni simulate. Questi due moduli sono quindi verificati solo dalle prove manuali: in particolare, `TC-INT-08` sulla cache non fa parte di `npm test` ed è stato eseguito a parte, come riportato nel [report di regressione](regression-test-execution.md#23-verbale).

```bash
node --test --experimental-test-coverage \
  --test-coverage-include='src/**' --test-coverage-include='extension.js' \
  test/baseline/baseline.test.js test/cr1/llm-factory.test.cjs \
  test/cr2/local-llm.test.cjs test/cr2/cr2-regression.test.cjs \
  test/cr3/usage-dashboard.test.cjs
```

## 5. Strategia di regressione

Per i test automatici si adotta il **retest-all**: dopo ogni modifica si riesegue tutta la suite.

- **Perché non una selezione.** Le tre CR toccano gli stessi file (`agent.js`, `llmFactory.js`, `explainCodeCommand.js`), quindi una selezione escluderebbe pochi casi. La suite completa dura circa un secondo: selezionare costerebbe più che rieseguire e aggiungerebbe il rischio di saltare un test utile.
- **La baseline resta eseguibile.** `test/baseline/baseline.test.js` conserva le asserzioni originali e gira insieme alle suite nuove.
- **Le suite si accumulano.** I test della CR1 girano dopo la CR2, e quelli di CR1 e CR2 dopo la CR3.

Le prove con modelli reali e quelle manuali sono lente e, nel caso di OpenAI, a pagamento. Per queste si **selezionano** i casi in base al CIS: si ripetono quando una CR modifica factory, planner, stato dell'agente o Explain Code. Tutte e tre le CR rientrano in questa condizione.

## 6. Ambiente e strumenti

| Strumento | Uso |
| --- | --- |
| Node.js con `node:test` | Test automatici e copertura |
| ESLint | Analisi statica, eseguita prima di ogni `npm test` |
| esbuild | Verifica della compilazione |
| VS Code, Extension Development Host | Prove manuali di comandi, pagine e decorazioni |
| OpenAI API, `gpt-4o` | Prova con modello cloud |
| Ollama e LM Studio, `qwen2.5-coder` 3B | Prove con modelli locali |

Le chiavi si leggono da un file `.env` escluso da Git.

## 7. Procedura e criteri

**Ingresso.** Dipendenze installate con `npm ci` e compilazione riuscita con `npm run compile`.

**Esecuzione.** Per ogni CR: `npm test`, poi prove con modelli reali, poi prova manuale di Explain Code a cache vuota.

**Sospensione.** Ci si ferma se la compilazione fallisce o se fallisce un test della baseline prima superato. Si riprende dopo la correzione, rieseguendo l'intera suite.

**Uscita.** Il collaudo è concluso quando:

- [x] `npm test` termina senza fallimenti: 38 test su 38, 26 dicembre 2026, commit `9e99cee`;
- [x] ogni criterio di accettazione ha almeno un caso associato (sezione 4);
- [ ] la prova con OpenAI è ripetuta e documentata sulla versione finale;
- [ ] le prove con Ollama e LM Studio sono ripetute e documentate sulla versione finale.

Le ultime due condizioni sono aperte. L'ultima esecuzione documentata con OpenAI è del 18 ottobre 2026, sulla baseline. Quelle con Ollama e LM Studio sono dell'8 dicembre 2026, sul commit `d82ecc6`, prima della CR3.

| Prova sulla versione finale | Data | Commit | Modello | Esito | Eseguita da |
| --- | --- | --- | --- | --- | --- |
| OpenAI | [da completare] | [da completare] | [da completare] | [da completare] | [da completare] |
| Ollama | [da completare] | [da completare] | [da completare] | [da completare] | [da completare] |
| LM Studio | [da completare] | [da completare] | [da completare] | [da completare] | [da completare] |

## 8. Rischi

| Rischio | Contromisura |
| --- | --- |
| I modelli reali danno risposte variabili | I test automatici usano risposte simulate; quelle reali si valutano su formato e presenza delle spiegazioni |
| Una simulazione può differire dal servizio vero | Prove end-to-end con OpenAI, Ollama e LM Studio |
| Un server locale può omettere i token | Casi dedicati ai valori mancanti (`TC-CR3-02`, `TC-CR3-06`) |
| Alcuni modelli OpenAI selezionabili possono rifiutare il limite di 10.000 token di risposta | GPT-4 Turbo e GPT-3.5 Turbo non sono stati provati; il limite era già nel codice originale |

## 9. Responsabilità e documenti prodotti

Le issue di collaudo [#4](https://github.com/Sxlvo/tars/issues/4) e [#7](https://github.com/Sxlvo/tars/issues/7) sono assegnate a entrambi gli autori.

| Fase | Specifica | Esecuzione |
| --- | --- | --- |
| Prima delle modifiche | [before-change-test-specification.md](before-change-test-specification.md) | [before-change-test-execution.md](before-change-test-execution.md) |
| Dopo le modifiche | [after-change-test-specification.md](after-change-test-specification.md) | [after-change-test-execution.md](after-change-test-execution.md) |
| Regressione | Casi invariati della specifica after change | [regression-test-execution.md](regression-test-execution.md) |
