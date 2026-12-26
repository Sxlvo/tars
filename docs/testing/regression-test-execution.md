# Report di Esecuzione dei Test di Regressione (TARS)

**Progetto**: TARS — Extension for Visual Studio Code  
**Corso**: Ingegneria del Software – Tecniche Avanzate  
**Repository**: [Sxlvo/tars](https://github.com/Sxlvo/tars)  
**Milestone**: M3 — Implementation & Testing  
**Riferimento GitHub**: Issue #7 (*After Change – Test Specification, Execution & Regression*)  
**Confronto**: Baseline (`6070062`) $\rightarrow$ Sistema Finale post-CR1, CR2 e CR3  
**Autori**: Salvatore Lepore, Salvador Davide Passarelli  
**Data**: 26 Dicembre 2026  

---

## 1. Obiettivo del Testing di Regressione

Il testing di regressione ha l'obiettivo di dimostrare che l'integrazione sequenziale di:
- **CR1** (*Centralizzazione dell'inizializzazione dei client LLM tramite `LLMFactory`*),
- **CR2** (*Supporto ai modelli open-weight locali tramite endpoint OpenAI-compatible*),
- **CR3** (*Dashboard locale delle statistiche di utilizzo, token e stima costi*),

**non ha introdotto regressioni** sulle funzionalità preesistenti di TARS (compilazione, attivazione VS Code, flusso OpenAI cloud, Theory of Mind, RAG/costrutti, cache delle spiegazioni e rendering delle decorazioni inline) e che ciascuna CR successiva ha preservato integralmente le garanzie introdotte dalle CR precedenti.

---

## 2. Confronto Sintetico Before-Change vs After-Change

| Categoria Baseline | Before-Change (`6070062`) | After-Change (Post CR1+CR2+CR3) | Variazione / Note di Regressione |
|---|:---:|:---:|---|
| **TC-ENV (Ambiente & Build)** | 2 PASS / 1 FAIL | **3 PASS / 0 FAIL** | Preservati `npm ci` e `npm run compile`; risolto il fallimento di `npm run lint` (`0 errors`). |
| **TC-VSC (Lifecycle & Comandi)** | 3 PASS / 0 FAIL | **3 PASS / 0 FAIL** | Tutti i 12 comandi originali preservati + 1 nuovo comando `tars.show-usage-dashboard`. |
| **TC-CFG (Configurazione & Stato)** | 5 PASS / 1 FAIL | **6 PASS / 0 FAIL** | Configurazioni OpenAI preesistenti pienamente retrocompatibili; risolto il bug `llmType`. |
| **TC-TOM (Theory of Mind)** | 3 PASS / 0 FAIL | **3 PASS / 0 FAIL** | Nessuna regressione su questionario ToM, salvataggio, log e flush di `userMind`. |
| **TC-INT (Factory, Grafo, Utils, Cache)** | 8 PASS / 0 FAIL | **8 PASS / 0 FAIL** | Topologia grafo (`plannerNode` $\rightarrow$ `syntaxCheck`), `agentUtils` e `cache.js` invariati e funzionanti. |
| **TC-E2E (Flusso End-to-End)** | 1 PASS / 1 FAIL | **2 PASS / 0 FAIL** | Flusso OpenAI cloud preservato; aggiunto supporto completo a Ollama e LM Studio. |
| **TOTALE BASELINE (25 casi)** | **22 PASS / 3 FAIL (88%)** | **25 PASS / 0 FAIL (100%)** | **0 regressioni introdotte; 3 limiti/difetti preesistenti risolti.** |

---

## 3. Matrice Analitica di Non-Regressione per Sottosistema

### 3.1 Regressione sulla Suite Originale di Baseline (`test/baseline/baseline.test.js`)

La suite storica scritta in Milestone M1 è stata mantenuta intatta senza alterarne le asserzioni ed eseguita sul codice finale post-CR3:

| Test Suite / Caso | Oggetto della Verifica di Non-Regressione | Esito |
|---|---|---|
| `TC-INT-01` | `LLMFactory.createLLM(LLMType.OPENAI, 'gpt-4o', ...)` continua a restituire `ChatOpenAI` con `maxTokens: 10000` e `temperature: 0`. | **`PASS`** |
| `TC-INT-02` | `LLMFactory.createLLM(LLMType.DEEPSEEK, ...)` preserva il ramo DeepSeek con `maxTokens: 1000`. | **`PASS`** |
| `TC-INT-03` | `LLMType.OLLAMA` (vecchio ramo nativo non OpenAI-compatible) mantiene l'eccezione controllata prevista. | **`PASS`** |
| `TC-INT-04` | Tipi LLM sconosciuti continuano a sollevare `Error("No valid LLM type provided.")`. | **`PASS`** |
| `TC-INT-05` | `LLMFactory.createLLM.length` rimane `3` grazie al parametro opzionale `options = {}` e all'uso di `AsyncLocalStorage` per il tap HTTP di CR3. | **`PASS`** |
| `TC-INT-06` | Il grafo LangGraph mantiene esattamente i nodi attivi `['plannerNode', 'syntaxCheck']`, senza riattivazioni accidentali di `critiqueNode`. | **`PASS`** |
| `TC-INT-07a/b/c` | `doubleBraces`, `cleanLLMAnswer` ed `extractUsedConstructs` producono gli stessi output della baseline. | **`PASS`** |
| `TC-INT-08` | `src/utils/cache.js` continua a leggere/scrivere correttamente tramite hash SHA-256 senza essere alterato dall'azzeramento delle statistiche CR3. | **`PASS`** |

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
| Esecuzione integrale test automatici | `npm test` | **`PASS`** (**37/37 test superati**, `0 fail`) |

---

## 4. Conclusioni

L'esecuzione completa della batteria di regressione conferma che:
1. Tutte le funzionalità originali di TARS (OpenAI cloud, Theory of Mind, retrieval RAG/costrutti, cache delle spiegazioni, decorazioni inline e comandi VS Code) operano senza alcuna degradazione funzionale.
2. Le tre Change Request (**CR1**, **CR2**, **CR3**) convivono in modo coerente sullo stesso grafo LangGraph, sulla stessa `LLMFactory` e sullo stesso comando `Explain Code`, superando il **100% dei test automatici (37/37)** e di collaudo.
