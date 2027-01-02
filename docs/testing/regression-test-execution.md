# Report di Esecuzione dei Test di Regressione (TARS)

**Progetto**: TARS — Extension for Visual Studio Code  
**Corso**: Ingegneria del Software – Tecniche Avanzate  
**Repository**: [Sxlvo/tars](https://github.com/Sxlvo/tars)  
**Milestone**: M3 — Implementation & Testing  
**Riferimento GitHub**: Issue #7 (*After Change – Test Specification, Execution & Regression*)  
**Confronto**: Baseline (`6070062`) $\rightarrow$ Sistema Finale post-CR1, CR2 e CR3  
**Autori**: Salvatore Lepore, Salvador Davide Passarelli  
**Data**: 26 Dicembre 2026; casi invariati rieseguiti il 2 Gennaio 2027  

---

## 1. Obiettivo del Testing di Regressione

Il testing di regressione ha l'obiettivo di verificare che l'integrazione sequenziale di:
- **CR1** (*Centralizzazione dell'inizializzazione dei client LLM tramite `LLMFactory`*),
- **CR2** (*Supporto ai modelli open-weight locali tramite endpoint OpenAI-compatible*),
- **CR3** (*Dashboard locale delle statistiche di utilizzo, token e stima costi*),

**non abbia introdotto regressioni** sulle funzionalità preesistenti di TARS (compilazione, attivazione VS Code, flusso OpenAI cloud, Theory of Mind, RAG/costrutti, cache delle spiegazioni e rendering delle decorazioni inline) e che ciascuna CR successiva abbia preservato le garanzie introdotte dalle CR precedenti.

---

## 2. Esecuzione dei Casi Invariati

I 17 casi sono quelli classificati come invariati nella [specifica after change, sezione 2.1](after-change-test-specification.md#21-riepilogo-numerico-evoluzione-test-suite). Procedura e risultato atteso sono nella [specifica before change](before-change-test-specification.md).

### 2.1 Ambiente

| | |
|---|---|
| **Data** | 2 gennaio 2027 |
| **Versione** | commit `4035026`. Il codice è quello di `9e99cee`: i commit successivi cambiano solo la documentazione |
| **Sistema** | Linux x64, Node.js v22.24.0, npm 10.9.9 |
| **VS Code** | code-server 4.151.0 (VS Code 1.151.0 nel browser), con `misc/tars-0.0.2.vsix` installato. Comandi e pagine azionati da uno script |

Il bundle contenuto nel `.vsix` è identico a quello prodotto da `npm run package` sulla versione provata.

### 2.2 Criterio per gli Esiti

- **PASS**: l'obiettivo del caso è raggiunto. Se un messaggio è diverso da quello scritto nella specifica, la differenza è indicata.
- **FAIL**: l'obiettivo non è raggiunto.
- **NON ESEGUITO**: manca una prova sulla versione finale.

### 2.3 Verbale

| ID | Caso | Come è stato eseguito | Risultato ottenuto | Esito |
|---|---|---|---|:---:|
| **TC-ENV-01** | Installazione delle dipendenze | `npm ci` | Codice di uscita 0, 680 pacchetti installati. | **`PASS`** |
| **TC-ENV-02** | Compilazione | `npm run compile` | Codice di uscita 0, `dist/extension.js` generato. | **`PASS`** |
| **TC-VSC-01** | Attivazione dell'estensione | VS Code nel browser, estensione installata dal `.vsix` invece che avviata con `F5` | Estensione attivata al primo comando, senza errori. | **`PASS`** |
| **TC-VSC-03** | Ricerca di `Explain Code` nella Command Palette | VS Code nel browser | Il comando compare cercando `Explain Code`. Non compare cercando `TARS`, come nella baseline. | **`PASS`** |
| **TC-CFG-04** | Visualizzazione della configurazione | VS Code nel browser, configurazione `gpt-4o` salvata | Nessuna finestra informativa. Modello, tipo e chiave mascherata compaiono solo nella console di debug. | **`FAIL`** |
| **TC-CFG-05** | Cancellazione della configurazione | VS Code nel browser | Configurazione eliminata; la lettura successiva mostra `No TARS configuration found`. Messaggio ottenuto: `TARS configuration cleared`. | **`PASS`** (1) |
| **TC-TOM-01** | Apertura del questionario | VS Code nel browser | Pagina aperta con tutte le 7 domande. | **`PASS`** |
| **TC-TOM-02** | Salvataggio del profilo | VS Code nel browser | Risposte salvate e rilette con `Log User Mind`. Messaggio ottenuto: `Configuration saved successfully!`. | **`PASS`** (1) |
| **TC-TOM-03** | Visualizzazione e cancellazione del profilo | VS Code nel browser | `Log User Mind` mostra il profilo; dopo `Flush Tars State` risponde `No user profile found.`. La cancellazione non mostra alcuna notifica. | **`PASS`** (1) |
| **TC-INT-01** | Client OpenAI dalla factory | `npm test`, suite baseline | `ChatOpenAI` con `gpt-4o`, `temperature: 0`, `maxTokens: 10000`. | **`PASS`** |
| **TC-INT-02** | Client DeepSeek dalla factory | `npm test`, suite baseline | `ChatOpenAI` con `deepseek-chat`, `maxTokens: 1000`. | **`PASS`** |
| **TC-INT-03** | Vecchio tipo Ollama nella factory | `npm test`, suite baseline | Eccezione `No valid LLM type provided.`, come previsto. | **`PASS`** |
| **TC-INT-04** | Tipo di modello sconosciuto | `npm test`, suite baseline | Eccezione `No valid LLM type provided.`, come previsto. | **`PASS`** |
| **TC-INT-06** | Nodi del grafo | `npm test`, suite baseline | Solo `plannerNode` e `syntaxCheck`. | **`PASS`** |
| **TC-INT-07** | Funzioni di utilità | `npm test`, suite baseline (`07a`, `07b`, `07c`) | Le tre funzioni danno i risultati attesi. | **`PASS`** |
| **TC-INT-08** | Cache delle spiegazioni | Script dedicato su una copia di `src/utils/cache.js`; il caso non fa parte di `npm test` | Spiegazione salvata e riletta; chiave SHA-256 corretta nel file JSON; dato ancora presente dopo aver ricaricato il modulo. | **`PASS`** |
| **TC-E2E-01** | Spiegazione con OpenAI reale | Richiede una chiave OpenAI con credito | L'unica esecuzione documentata è del 18 ottobre 2026 sulla baseline (`6070062`). | **`NON ESEGUITO`** |
| **Totale** | **17 casi** | | | **15 PASS, 1 FAIL, 1 non eseguito** |

(1) Obiettivo raggiunto, ma il messaggio è diverso da quello indicato nella specifica o assente.

### 2.4 Osservazioni

**Nessuna differenza rilevata rispetto al codice originale.** Le differenze in `TC-CFG-04`, `TC-CFG-05`, `TC-TOM-02` e `TC-TOM-03` non sono regressioni. Nel commit della baseline `6070062` il codice mostra gli stessi messaggi, e in `TC-CFG-04` scrive già solo nella console. Il [verbale before change](before-change-test-execution.md) riporta invece i messaggi attesi: su questi quattro casi non coincide con il codice.

**TC-E2E-01.** Il percorso OpenAI è coperto sulla versione finale dai test automatici con risposte simulate (sezione 3.2). La prova reale si ripete con `node test/baseline/e2e_openai.test.js` e si registra nella [sezione 7 del Test Plan](test-plan.md#7-procedura-e-criteri).

### 2.5 Confronto con la Baseline

La tabella riguarda tutti i 25 casi della baseline: i 17 invariati e gli 8 modificati, verbalizzati in [`after-change-test-execution.md`](after-change-test-execution.md).

| Categoria | Before change (`6070062`) | After change | Note |
|---|:---:|:---:|---|
| **TC-ENV** | 2 PASS, 1 FAIL | 3 PASS | Risolto il fallimento di `npm run lint`. |
| **TC-VSC** | 3 PASS | 3 PASS | Ai 12 comandi originali si aggiunge la dashboard. |
| **TC-CFG** | 5 PASS, 1 FAIL | 5 PASS, 1 FAIL | Risolto `TC-CFG-06`. `TC-CFG-04` fallisce per un difetto già presente nella baseline, dove era stato segnato `PASS`. |
| **TC-TOM** | 3 PASS | 3 PASS | `tomCommand.js` non è cambiato. |
| **TC-INT** | 8 PASS | 8 PASS | `agentUtils.js` e `cache.js` non sono cambiati. |
| **TC-E2E** | 1 PASS, 1 FAIL | 1 PASS, 1 non eseguito | `TC-E2E-02` superato l'8 dicembre sul commit `d82ecc6`, prima della CR3. `TC-E2E-01` da ripetere. |
| **Totale (25 casi)** | **22 PASS, 3 FAIL** | **23 PASS, 1 FAIL, 1 non eseguito** | Nessuna regressione rilevata nei casi eseguiti. |

---

## 3. Verifiche di Regressione con i Test Automatici

### 3.1 Suite Originale di Baseline (`test/baseline/baseline.test.js`)

La suite scritta in Milestone M1 è eseguita sul codice finale senza modifiche alle asserzioni: 10 test superati su 10. Oltre ai casi invariati della sezione 2.3, comprende:

- `TC-INT-05`: `LLMFactory.createLLM.length` resta `3` grazie al parametro opzionale `options = {}`.
- `TC-CFG-06`: il test storico dimostra il difetto originale con un'espressione scritta nel test stesso. Il suo superamento non prova la correzione, che è verificata dalla suite CR1.

### 3.2 Regressione Incrociata CR1 $\leftarrow$ CR2 e CR3 (`test/cr1/llm-factory.test.cjs`)

Verifica che l'aggiunta degli endpoint locali (CR2) e della raccolta dei token/statistiche (CR3) non abbia alterato il refactoring di CR1 né il flusso cloud OpenAI:

| Verifica di Regressione | Risultato Osservato | Esito |
|---|---|---|
| Firma di chiamata a `LLMFactory.createLLM` per OpenAI | Invocata esattamente con `[LLMType.OPENAI, 'gpt-4o', 'mock-key']` senza argomenti extra inattesi. | **`PASS`** |
| Retrocompatibilità configurazioni OpenAI salvate (`"openai"` e `"api"`) | Entrambe continuano a funzionare senza richiedere riconfigurazione da parte dell'utente. | **`PASS`** |
| Formato `outputString`, `outputStructure` e decorazioni editor | Identico formato `[{ text, description }]`, identico testo di decorazione inline nell'editor, identico comportamento di cache hit alla seconda esecuzione. | **`PASS`** |

### 3.3 Regressione Incrociata CR2 $\leftarrow$ CR3 (`test/cr2/local-llm.test.cjs` e `test/cr2/cr2-regression.test.cjs`)

Verifica che la strumentazione di `explainCodeCommand.js`, `agent.js` e `llmFactory.js` per la dashboard CR3 non abbia introdotto regressioni sul supporto ai modelli locali o sulla gestione degli errori:

| Verifica di Regressione | Risultato Osservato | Esito |
|---|---|---|
| Creazione client locale e fallback di parsing JSON raw | `withStructuredOutput` per modelli locali e relativo fallback `cleanLLMAnswer` + `schema.parse` continuano a funzionare anche con raccolta `usageCollector` attiva. | **`PASS`** |
| Isolamento credenziali `openaiApiKey` vs `localApiKey` | Passaggio bidirezionale tra provider nella Webview preserva entrambe le chiavi senza fughe di credenziali. | **`PASS`** |
| Primo avvio senza configurazione | Apre `TARS Configuration`, mostra il messaggio informativo e non emette `"Task Completed!"`. | **`PASS`** |
| Notifica `"Task Completed!"` su errori e risposte parziali | Mai mostrata su assenza editor, URL invalido, `ECONNREFUSED`, risposta vuota/estranea o match parziale; regolarmente mostrata a completamento riuscito. | **`PASS`** |
| Indipendenza tra reset statistiche CR3 e stato TARS | `clearUsageHistory()` cancella esclusivamente `tarsUsageHistory`, lasciando intatti `tarsConfiguration`, `userMind` e `explanationCache.json`. | **`PASS`** |

### 3.4 Regressione Build & Packaging Estensione VS Code

| Controllo | Comando | Esito |
|---|---|---|
| Linting statico dell'intero progetto | `npm run lint` | **`PASS`** (`0 errors`) |
| Compilazione bundle sviluppo | `npm run compile` | **`PASS`** (`dist/extension.js` generato senza errori) |
| Compilazione bundle produzione | `npm run package` | **`PASS`** (`dist/extension.js` minificato per rilascio VSIX) |
| Esecuzione integrale test automatici | `npm test` | **`PASS`** (**38/38 test superati**, `0 fail`) |

---

## 4. Conclusioni

1. Dei 17 casi invariati, 15 sono superati, 1 fallisce per un difetto già presente nel codice originale (`TC-CFG-04`) e 1 non è stato eseguito sulla versione finale (`TC-E2E-01`).
2. Nei casi eseguiti non sono emerse regressioni dovute a CR1, CR2 o CR3. Tutti i 38 test automatici sono superati.
3. Per completare la regressione resta la prova reale con OpenAI. Sono da ripetere dopo la CR3 anche quelle con Ollama e LM Studio, che riguardano i casi modificati e aggiunti.
