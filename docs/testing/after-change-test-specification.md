# Specifica dei Casi di Test — After Change (TARS)

**Progetto**: TARS — Extension for Visual Studio Code  
**Corso**: Ingegneria del Software – Tecniche Avanzate  
**Repository**: [Sxlvo/tars](https://github.com/Sxlvo/tars)  
**Milestone**: M3 — Implementation & Testing  
**Riferimento GitHub**: Issue #7 (*After Change – Test Specification, Execution & Regression*)  
**Change Request Coperte**:
- **CR1** (Issue #1): *Refactoring LLM Architecture*
- **CR2** (Issue #2): *Support for Local Open-Weight LLMs*
- **CR3** (Issue #9): *Dashboard locale delle statistiche di utilizzo*  
**Autori**: Salvatore Lepore, Salvador Davide Passarelli  
**Data**: 26 Dicembre 2026  

---

## 1. Obiettivo e Ambito

Il presente documento aggiorna e formalizza la **Specifica dei Casi di Test — After Change** del sistema TARS a seguito dell'implementazione completa delle tre Change Request approvate (**CR1**, **CR2**, **CR3**).

In accordo con la baseline definita in [`before-change-test-specification.md`](before-change-test-specification.md) e con i requisiti della **Issue #7**, il documento:
1. Classifica in modo tracciabile tutti i casi di test rispetto alla baseline (**Invariati**, **Modificati**, **Eliminati**, **Aggiunti**).
2. Definisce identità, obiettivo, precondizioni, procedura e risultato atteso per ciascun caso di test delle nuove funzionalità e dei percorsi modificati.

I risultati dell'esecuzione dei test funzionali sulle modifiche e dei test di regressione sono verbalizzati rispettivamente in:
- [`after-change-test-execution.md`](after-change-test-execution.md)
- [`regression-test-execution.md`](regression-test-execution.md)

---

## 2. Tracciabilità rispetto alla Baseline (Invariati, Modificati, Eliminati, Aggiunti)

### 2.1 Riepilogo Numerico Evoluzione Test Suite

| Stato rispetto alla Baseline | Conteggio | Riferimenti ID |
|---|:---:|---|
| **Invariati** (regressione pura) | **17** | `TC-ENV-01`, `TC-ENV-02`, `TC-VSC-01`, `TC-VSC-03`, `TC-CFG-04`, `TC-CFG-05`, `TC-TOM-01..03`, `TC-INT-01..04`, `TC-INT-06..08`, `TC-E2E-01` |
| **Modificati** (attese aggiornate per CR1/CR2/CR3) | **8** | `TC-ENV-03`, `TC-VSC-02`, `TC-CFG-01`, `TC-CFG-02`, `TC-CFG-03`, `TC-CFG-06`, `TC-INT-05`, `TC-E2E-02` |
| **Eliminati** | **0** | Nessun caso di test della baseline è stato rimosso (la suite storica `test/baseline/baseline.test.js` resta eseguibile a scopo di non-regressione). |
| **Aggiunti** (nuovi test CR1, CR2, CR3) | **21** | `TC-CR1-01..03` (3), `TC-CR2-01..09` (9), `TC-CR3-01..09` (9) |
| **Totale Casi Specificati After-Change** | **46** | Copertura completa M1 + CR1 + CR2 + CR3 |

> [!NOTE]
> Nel conteggio sopra: i 25 test della baseline si ripartiscono in **17 invariati** e **8 aggiornati/evoluti** nel comportamento di sistema (`TC-ENV-03`, `TC-VSC-02`, `TC-CFG-01`, `TC-CFG-02`, `TC-CFG-03`, `TC-CFG-06`, `TC-INT-05`, `TC-E2E-02`), a cui si sommano **21 nuovi casi di test** dedicati a CR1, CR2 e CR3, per un totale complessivo di **46 casi di test**.

### 2.2 Dettaglio Test Baseline Modificati

| ID Baseline | Motivo della Modifica | Nuovo Risultato Atteso After-Change |
|---|---|---|
| **TC-ENV-03** | Esclusione di `dist/` in `eslint.config.mjs` | `npm run lint` termina con **0 errori** sull'intero repository. |
| **TC-VSC-02** | Introduzione comando dashboard (CR3) | Corrispondenza biunivoca su **13 comandi** (i 12 originali + `tars.show-usage-dashboard`). |
| **TC-CFG-01** | Selettore provider Cloud / Local (CR2) | Webview espone selettore `Provider` (`openai` / `local`), campi OpenAI e campi Local (`endpointUrl`, `localModelName`, `localApiKey`). |
| **TC-CFG-02** | Validazione per provider (CR2) | Obbligatorietà `openaiApiKey` per OpenAI; validazione URL `http/https` e `Model Name` obbligatori (con chiave opzionale) per Local. |
| **TC-CFG-03** | Separazione credenziali provider (CR2) | Salvataggio in `tarsConfiguration` con credenziali separate (`openaiApiKey` vs `localApiKey`) senza sovrascrittura o leak tra provider. |
| **TC-CFG-06** | Risoluzione `llmType` armonizzata (CR1/CR2) | `"openai"` e `"api"` risolvono in `LLMType.OPENAI`; `"local"` risolve in `LLMType.LOCAL`. |
| **TC-INT-05** | `LLMFactory` accetta `options` opzionale (CR2/CR3) | `LLMFactory.createLLM(llmType, modelName, apiKey, options = {})` mantiene `length === 3` (parametro default) ma supporta `endpointUrl` e hook `AsyncLocalStorage` per `usage`. |
| **TC-E2E-02** | Supporto nativo LLM locali (CR2) | L'esecuzione End-to-End su server locali OpenAI-compatible (**Ollama** e **LM Studio**) ha esito **`PASS`**. |

---

## 3. Specifica dei Nuovi Casi di Test — CR1 (Refactoring LLM Architecture)

#### TC-CR1-01: Delegazione dell'inizializzazione LLM dal Planner a `LLMFactory`
- **Obiettivo**: Verificare che `planner()` in `src/agent/agent.js` non istanzi più direttamente `ChatOpenAI`, ma invochi `await LLMFactory.createLLM(...)` preservando i parametri OpenAI (`temperature: 0`, `maxTokens: 10000`, `maxRetries: 5`) e `withStructuredOutput(schema, { strict: true })`.
- **Precondizioni**: Mock di `ChatOpenAI` attivo; stato agente configurato con `LLMType.OPENAI`, `modelName: "gpt-4o"`, `llmAPI: "mock-key"`.
- **Procedura**: Compilare `agent` ed eseguire `agent.compile().invoke(state)`.
- **Risultato Atteso**: `LLMFactory.createLLM` viene invocata esattamente una volta con `(LLMType.OPENAI, "gpt-4o", "mock-key")`; `syntaxCheckMessage === "OK"` e `outputStructure` contiene le spiegazioni normalizzate.

#### TC-CR1-02: Retrocompatibilità di `Explain Code` con configurazioni `"openai"` e `"api"`
- **Obiettivo**: Verificare che sia le configurazioni salvate dalla webview (`llmType: "openai"`) sia eventuali valori legacy (`llmType: "api"`) vengano risolti in `LLMType.OPENAI`, popolino la cache delle spiegazioni e applichino le decorazioni nell'editor.
- **Precondizioni**: Editor attivo con selezione; `tarsConfiguration` impostata prima con `"openai"` e poi con `"api"`.
- **Procedura**: Invocare `explainCodeCommand(context)` due volte consecutive per ciascun tipo.
- **Risultato Atteso**: La prima chiamata invoca `LLMFactory` con `LLMType.OPENAI`, salva la spiegazione in cache e applica la decorazione; la seconda chiamata legge dalla cache senza invocare nuovamente il modello.

#### TC-CR1-03: Propagazione controllata degli errori di invocazione del modello nel grafo
- **Obiettivo**: Verificare che un'eccezione sollevata dal modello durante `chain.invoke()` mostri un messaggio di errore comprensibile in VS Code e rigetti la promessa del grafo senza crash non gestiti.
- **Precondizioni**: Mock del modello configurato per sollevare `Error("Mock model failure")`.
- **Procedura**: Invocare `graph.invoke(state)`.
- **Risultato Atteso**: La chiamata rigetta con `/Mock model failure/` e `vscode.window.showErrorMessage` viene invocata.

---

## 4. Specifica dei Nuovi Casi di Test — CR2 (Support for Local Open-Weight LLMs)

#### TC-CR2-01: Creazione client `LLMType.LOCAL` con `baseURL` normalizzato e fallback API key
- **Obiettivo**: Verificare che `LLMFactory.createLLM` configuri `ChatOpenAI` con `configuration.baseURL` privo di slash finali superflui e usi il placeholder `"local-no-key"` quando la chiave locale è assente.
- **Precondizioni**: Modulo `LLMFactory` caricato.
- **Procedura**: Invocare `LLMFactory.createLLM(LLMType.LOCAL, "llama3.2", null, { endpointUrl: "http://localhost:11434/v1/" })`.
- **Risultato Atteso**: Istanza `ChatOpenAI` con `model === "llama3.2"`, `clientConfig.baseURL === "http://localhost:11434/v1"`, `apiKey === "local-no-key"`.

#### TC-CR2-02: Preservazione di token di autenticazione esplicito per server locali
- **Obiettivo**: Verificare che un token locale configurato dall'utente (es. LM Studio / proxy locale autenticato) venga passato al client.
- **Precondizioni**: Modulo `LLMFactory` caricato.
- **Procedura**: Invocare `LLMFactory.createLLM(LLMType.LOCAL, "qwen2.5-coder:7b", "lm-studio-token", { endpointUrl: "http://localhost:1234/v1" })`.
- **Risultato Atteso**: `client.apiKey === "lm-studio-token"` e `client.clientConfig.baseURL === "http://localhost:1234/v1"`.

#### TC-CR2-03: Validazione URL endpoint e nome modello nella Factory e nella Webview
- **Obiettivo**: Verificare il rifiuto immediato di URL mancanti, malformati, con protocollo diverso da `http:`/`https:` o con nome modello vuoto, senza sovrascrivere la configurazione precedente.
- **Precondizioni**: `tarsConfiguration` valida già salvata.
- **Procedura**: Testare `LLMFactory.createLLM` e l'invio del form `configureTars` con URL vuoto, `"not-a-url"`, `"ftp://localhost:11434/v1"` e modello `"   "`.
- **Risultato Atteso**: Rifiuto con messaggio d'errore esplicito; configurazione precedente intatta in `globalState`.

#### TC-CR2-04: Fallback di parsing JSON per modelli locali privi di supporto `json_schema`
- **Obiettivo**: Verificare che, quando un server locale rifiuta `withStructuredOutput`, il planner ripieghi sull'invocazione raw del client, ripulisca blocchi Markdown/tag `<think>` e validi l'output tramite lo stesso schema Zod.
- **Precondizioni**: Mock client locale che fallisce su `withStructuredOutput` ma risponde con ```` ```json {"results":[...]} ``` ```` su invocazione diretta.
- **Procedura**: Invocare il grafo compilato con `LLMType.LOCAL`.
- **Risultato Atteso**: `syntaxCheckMessage === "OK"` e `outputStructure` popolato con la spiegazione estratta.

#### TC-CR2-05: Isolamento delle credenziali tra OpenAI e Local e mascheramento in `showConfig`
- **Obiettivo**: Verificare che il cambio provider `OpenAI <-> Local` non invii mai la chiave OpenAI all'endpoint locale, conservi le rispettive credenziali separate e non esponga mai chiavi in chiaro nei log.
- **Precondizioni**: Configurazione OpenAI salvata con `sk-fake-openai-123`.
- **Procedura**: Passare a `local` senza chiave, eseguire `Explain Code`, tornare a `openai`, ed eseguire `showConfig`.
- **Risultato Atteso**: Nessun leak della chiave OpenAI verso il provider locale; `showConfig` stampa `******`.

#### TC-CR2-06: Gestione sicura di chiavi legacy non verificate in configurazioni locali
- **Obiettivo**: Verificare che una vecchia configurazione `local` contenente solo `apiKey` (senza `localApiKey`) chieda conferma modale all'utente prima dell'uso.
- **Precondizioni**: `tarsConfiguration` con `{ llmType: "local", apiKey: "sk-ambiguous", endpointUrl: "http://localhost:11434/v1", llmName: "llama3.2" }`.
- **Procedura**: Eseguire `explainCodeCommand` simulando annullamento, `"Clear Key"` e `"Use as Local Key"`.
- **Risultato Atteso**: Con annullamento non parte alcuna chiamata LLM; con `"Clear Key"` migra a `localApiKey: null`; con `"Use as Local Key"` migra a `localApiKey: "local-legacy-token"`.

#### TC-CR2-07: Coerenza della notifica `"Task Completed!"` e gestione primo avvio
- **Obiettivo**: Verificare che `"Task Completed!"` compaia esclusivamente quando tutti i frammenti vengono spiegati con successo, e mai in caso di primo avvio non configurato, assenza di editor, URL invalido, connessione rifiutata (`ECONNREFUSED`) o risposta inutilizzabile.
- **Precondizioni**: Comando `tars.explain-code` registrato tramite `activate(context)`.
- **Procedura**: Eseguire `tars.explain-code` nei 5 scenari di errore e poi nello scenario di successo.
- **Risultato Atteso**: `"Task Completed!"` emesso solo nello scenario di successo.

#### TC-CR2-08: Separazione della cache per provider/endpoint/modello e validazione corrispondenza codice
- **Obiettivo**: Verificare che la cache distingua `(provider, endpointUrl, llmName)` e rifiuti o non memorizzi spiegazioni il cui campo `text` non corrisponde al codice sorgente analizzato (risposte parziali o allucinate).
- **Precondizioni**: Editor attivo; risposte simulate con snippet non corrispondente e con risposta mista (1 valido + 1 estraneo).
- **Procedura**: Invocare `tars.explain-code` con risposta totalmente estranea e con risposta parziale.
- **Risultato Atteso**: Risposta estranea rifiutata con errore e `cache.size === 0`; risposta parziale mostra le sole decorazioni valide con warning, restituisce `false` e non sporca la cache.

#### TC-CR2-09: Validazione End-to-End reale con Ollama e LM Studio
- **Obiettivo**: Verificare la generazione reale di spiegazioni strutturate tramite server locali **Ollama** (`http://localhost:11434/v1`) e **LM Studio** (`http://127.0.0.1:1234/v1`).
- **Precondizioni**: Runtime locale attivo con modello `qwen2.5-coder:3b` / `qwen2.5-coder-3b-instruct-mlx`.
- **Procedura**: Eseguire `node test/cr2/e2e_ollama.test.js` ed `Explain Code` nell'Extension Development Host a cache vuota.
- **Risultato Atteso**: Risposta JSON conforme allo schema Zod, `syntaxCheckMessage === "OK"` e decorazioni inline renderizzate nell'editor.

---

## 5. Specifica dei Nuovi Casi di Test — CR3 (Usage Statistics Dashboard)

#### TC-CR3-01: Registrazione e apertura del comando `TARS: Show Usage Dashboard`
- **Obiettivo**: Verificare che il comando `tars.show-usage-dashboard` sia dichiarato in `package.json` con titolo `"TARS: Show Usage Dashboard"`, registrato in `extension.js`, apra la Webview aggiornandosi all'apertura.
- **Precondizioni**: Estensione attivata tramite `activate(context)`.
- **Procedura**: Invocare il comando registrato `tars.show-usage-dashboard`, registrare una nuova richiesta e invocare nuovamente il comando.
- **Risultato Atteso**: Apertura del pannello `"TARS Usage Dashboard"` e aggiornamento immediato dei contatori alla riapertura.

#### TC-CR3-02: Rilevazione token di input, output e cached input senza perdita su output strutturati
- **Obiettivo**: Verificare che l'uso di `withStructuredOutput` non perda i metadati dei token, preservi il valore esplicito `0` (distinto da `null` mancante) e catturi i token consumati anche quando la risposta del modello fallisce la validazione JSON/schema.
- **Precondizioni**: Trasporto HTTP simulato tramite `fetch` con `ChatOpenAI` reale (`@langchain/openai` 0.4.9).
- **Procedura**:
  1. Invocare `explainCodeCommand` con risposta JSON valida e `usage: { prompt_tokens: 200, completion_tokens: 50, prompt_tokens_details: { cached_tokens: 40 } }`.
  2. Invocare con `usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }`.
  3. Invocare con payload non-JSON fuori schema, e con tool call non valide di `gpt-4-turbo` e `gpt-3.5-turbo`, ma `usage: { prompt_tokens: 140, completion_tokens: 15 }`.
- **Risultato Atteso**:
  1. `inputTokens: 200`, `outputTokens: 50`, `cachedInputTokens: 40`, spiegazione invariata.
  2. `inputTokens: 0`, `outputTokens: 0` (non `null`).
  3. Esito `failed` con messaggio d'errore comprensibile, ma consumi `inputTokens: 140`, `outputTokens: 15` e relativo costo regolarmente contabilizzati.

#### TC-CR3-03: Distinzione tra richieste e frammenti, esiti (`completed`, `partial`, `failed`) e durata media
- **Obiettivo**: Verificare che un avvio di `Explain Code` con editor attivo produca esattamente **una** voce di richiesta anche su file multi-frammento, classificando correttamente gli esiti, escludendo gli avvii senza editor attivo e calcolando la durata media sulle sole richieste `completed`.
- **Precondizioni**: Editor con 2 funzioni (`sum` e `mul`).
- **Procedura**:
  1. Invocare senza editor attivo.
  2. Invocare con 2 frammenti entrambi riusciti.
  3. Invocare con 1° frammento riuscito e 2° fallito.
  4. Invocare senza profilo ToM (errore pre-ciclo con editor attivo).
  5. Calcolare `summarizeUsageHistory` su richieste miste (`completed`, `partial`, `failed`).
- **Risultato Atteso**:
  1. Nessuna richiesta registrata senza editor.
  2. 1 richiesta `completed` (`fragmentsTotal: 2`, `fragmentsExplained: 2`).
  3. 1 richiesta `partial` (`fragmentsTotal: 2`, `fragmentsExplained: 1`).
  4. 1 richiesta `failed` (`llmCalls: 0`).
  5. `averageCompletedDurationMs` è la media aritmetica delle sole richieste con `status === "completed"`.

#### TC-CR3-04: Esclusione dei recuperi dalla cache delle spiegazioni dal conteggio chiamate LLM, token e costi
- **Obiettivo**: Verificare che i frammenti serviti da `getCachedExplanation()` incrementino `cachedFragments` senza aggiungere chiamate LLM, token o costi API.
- **Precondizioni**: 2 frammenti già presenti nella cache delle spiegazioni; configurazione OpenAI `gpt-4o`.
- **Procedura**: Eseguire `explainCodeCommand(context)`.
- **Risultato Atteso**: `status: "completed"`, `cachedFragments: 2`, `llmCalls: 0`, `inputTokens: 0`, `outputTokens: 0`, `estimatedCostUsd: 0`.

#### TC-CR3-05: Calcolo costi stimati, categorie tariffarie, tariffe ignote, modelli locali e totali parziali
- **Obiettivo**: Verificare l'accuratezza della stima dei costi API tramite tabella tariffaria locale, la sottrazione dei token in cache del provider dal conteggio base di input, la gestione di consumi/tariffe mancanti (`unavailable`), l'esclusione dei modelli locali (`not_applicable`) e l'indicazione `(Partial)` sui totali incompleti.
- **Precondizioni**: Modulo `pricing.js` e `usageTracker.js`.
- **Procedura**:
  1. Calcolare il costo per `gpt-4o` con `1,000,000` input (`400,000` cached), `200,000` output.
  2. Testare modello OpenAI con `outputTokens: null` e con modello sconosciuto (`custom-paid-unknown`).
  3. Testare provider `local` (anche con nome modello `gpt-4o`).
  4. Generare il riepilogo dashboard su un insieme misto di richieste cloud prezzabili e non prezzabili.
- **Risultato Atteso**:
  1. Costo esatto `$4.00` (`0.6 * $2.50 + 0.4 * $1.25 + 0.2 * $10.00`), con metadati tariffa allegati.
  2. `costStatus: "unavailable"`, `estimatedUsd: null`.
  3. `costStatus: "not_applicable"`, `estimatedUsd: null`.
  4. Il totale dashboard riporta l'importo delle richieste note marcato come `(Partial)` ed elenca le tariffe applicate.

#### TC-CR3-06: Rappresentazione grafica dei token e distinzione visiva tra valori noti, zero e dati mancanti
- **Obiettivo**: Verificare che i grafici a barre di Input Tokens e Output Tokens distinguano visivamente valori positivi (`data-token-state="known"`), consumi pari a zero (`data-token-state="zero"`) e dati non disponibili (`data-token-state="missing"` con indicatore `N/A`).
- **Precondizioni**: Storico contenente richieste con token positivi, `0` e `null`.
- **Procedura**: Renderizzare la dashboard tramite `showUsageDashboardCommand(context)` e ispezionare l'HTML dei due grafici.
- **Risultato Atteso**: Entrambi i grafici renderizzano slot distinti per `known`, `zero` e `missing` con legenda dedicata.

#### TC-CR3-07: Garanzia di privacy e sanitizzazione dei dati salvati
- **Obiettivo**: Verificare che nello storico `tarsUsageHistory` non vengano mai salvati codice sorgente, spiegazioni, prompt/risposte ToM o chiavi API, nemmeno se passati accidentalmente al builder.
- **Precondizioni**: Esecuzione con marcatori univoci in codice, spiegazione, profilo ToM e `openaiApiKey`.
- **Procedura**: Eseguire `explainCodeCommand` e `recordUsageRequest` con campi extra vietati, quindi ispezionare il JSON serializzato in `globalState`.
- **Risultato Atteso**: Nessun marcatore sensibile presente in `globalState`; ogni record contiene esclusivamente chiavi appartenenti alla whitelist `ALLOWED_RECORD_KEYS`.

#### TC-CR3-08: Limite di 50 richieste, persistenza al riavvio, concorrenza e azzeramento sicuro
- **Obiettivo**: Verificare la finestra scorrevole delle ultime 50 richieste, la persistenza dopo il riavvio dell'estensione, la serializzazione di scritture concorrenti ravvicinate e l'azzeramento (`Reset Statistics`) senza che richieste avviate prima del reset ripopolino lo storico cancellato.
- **Precondizioni**: `globalState` condiviso tra due istanze successive di `ExtensionContext`.
- **Procedura**:
  1. Eseguire 55 scritture concorrenti (`Promise.all`).
  2. Istanzare un nuovo `ExtensionContext` sullo stesso storage (simulazione riavvio VS Code).
  3. Avviare un tracker in-flight, invocare `clearUsageHistory` / messaggio webview `clearUsageStats`, e tentare il salvataggio della richiesta stale.
- **Risultato Atteso**:
  1. Conservate esattamente 50 richieste (`req-55` .. `req-6`).
  2. Tutte le 50 richieste (inclusi token e costi) sono integre dopo il riavvio.
  3. Lo storico viene azzerato (`0 / 50`), la vista si aggiorna subito e la richiesta stale precedente al reset viene scartata.

#### TC-CR3-09: Non-interferenza della raccolta statistiche sul risultato delle spiegazioni
- **Obiettivo**: Verificare che a parità di JSON restituito dal modello, `Explain Code` produca esattamente le stesse spiegazioni in cache e le stesse decorazioni nell'editor rispetto al sistema pre-CR3.
- **Precondizioni**: Suite di regressione CR1 (`test/cr1/llm-factory.test.cjs`) e CR2 (`test/cr2/cr2-regression.test.cjs`) attive.
- **Procedura**: Eseguire `npm test` verificando il contenuto della cache delle spiegazioni e gli oggetti decorazione generati.
- **Risultato Atteso**: Contenuto della cache `[{ text, description }]` e decorazioni inline identici al comportamento atteso pre-CR3.
