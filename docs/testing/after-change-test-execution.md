# Report di Esecuzione dei Test — After Change (TARS)

**Progetto**: TARS — Extension for Visual Studio Code  
**Corso**: Ingegneria del Software – Tecniche Avanzate  
**Repository**: [Sxlvo/tars](https://github.com/Sxlvo/tars)  
**Milestone**: M3 — Implementation & Testing  
**Riferimento GitHub**: Issue #7 (*After Change – Test Specification, Execution & Regression*)  
**Change Request Validate**: CR1 (Issue #1), CR2 (Issue #2), CR3 (Issue #9)  
**Autori**: Salvatore Lepore, Salvador Davide Passarelli  
**Data di Esecuzione**: 26 Dicembre 2026  
**Ambiente di Collaudo**:
- **Sistema Operativo**: macOS (Apple Silicon, arm64)
- **Runtime**: Node.js v24.x, npm v10.x
- **Host Applicativo**: Visual Studio Code v1.97+ (Extension Development Host)
- **Framework di Test**: Node.js Test Runner (`node --test`)
- **Runtimes LLM E2E** (8 dicembre 2026, commit `d82ecc6`): Ollama (`http://localhost:11434/v1`, `qwen2.5-coder:3b`), LM Studio (`http://127.0.0.1:1234/v1`, `qwen2.5-coder-3b-instruct-mlx`)

---

## 1. Sintesi Esecutiva (Executive Summary)

Il presente documento riporta gli esiti dell'esecuzione dei casi di test specificati in [`after-change-test-specification.md`](after-change-test-specification.md) per le funzionalità introdotte o modificate da **CR1**, **CR2** e **CR3**, nonché per gli elementi precedentemente falliti nella baseline ed ora risolti.

### Matrice Sintetica degli Esiti After-Change

| Area di Verifica | Casi Eseguiti | PASS | FAIL | BLOCKED | Esito |
|---|:---:|:---:|:---:|:---:|---|
| **Risoluzione Difetti Baseline (ENV, VSC, CFG, E2E)** | 8 | 8 | 0 | 0 | 100% risolti (`eslint` 0 errori, 13 comandi allineati, `llmType` coerente, LLM locali attivi) |
| **CR1 — Refactoring LLM Architecture (`TC-CR1`)** | 3 | 3 | 0 | 0 | 100% superati (`LLMFactory` centralizzata nel planner, structured output preservato) |
| **CR2 — Local Open-Weight LLMs (`TC-CR2`)** | 9 | 9 | 0 | 0 | 100% superati (unit/mock + collaudo reale su Ollama e LM Studio) |
| **CR3 — Usage Statistics Dashboard (`TC-CR3`)** | 9 | 9 | 0 | 0 | 100% superati (token, costi, grafici, privacy, 50 record, persistenza e reset) |
| **TOTALE VERIFICHE AFTER-CHANGE** | **29** | **29** | **0** | **0** | **Percentuale di successo: 100% (29/29 PASS)** |

*(I restanti 17 casi invariati della baseline sono rendicontati in dettaglio nel documento dedicato [`regression-test-execution.md`](regression-test-execution.md): 15 superati, 1 fallito per un difetto già presente nel codice originale e 1 non eseguito sulla versione finale).*

**Prove con modelli locali.** `TC-E2E-02` e `TC-CR2-09` sono stati eseguiti l'8 dicembre 2026 sul commit `d82ecc6`, dopo la CR2 e prima della CR3. Non sono stati ripetuti sulla versione finale; gli altri 27 casi sì.

---

## 2. Verbale di Esecuzione — Casi Modificati dalla Baseline

| ID | Descrizione | Risultato Effettivo After-Change | Stato |
|---|---|---|:---:|
| **TC-ENV-03** | Analisi statica `npm run lint` | `eslint.config.mjs` esclude `dist/`. L'esecuzione di `npm run lint` analizza tutti i sorgenti e i test terminando con **`0 errors`** (20 warning preesistenti non bloccanti). | **`PASS`** |
| **TC-VSC-02** | Allineamento `package.json` vs `extension.js` | Tutti i **13 comandi** dichiarati in `package.json` (incluso `tars.show-usage-dashboard` — `"TARS: Show Usage Dashboard"`) sono registrati in `extension.js`. | **`PASS`** |
| **TC-CFG-01** | Apertura Webview configurazione multi-provider | La Webview `"TARS Configuration"` mostra il selettore `Provider` (`OpenAI (Cloud)` / `Local / OpenAI-compatible`) e commuta dinamicamente i campi dedicati. | **`PASS`** |
| **TC-CFG-02** | Validazione input per provider | Per OpenAI blocca chiavi vuote; per Local blocca URL mancanti/non `http(s)` e `Model Name` vuoti, consentendo token locale opzionale. | **`PASS`** |
| **TC-CFG-03** | Persistenza configurazione con credenziali separate | `tarsConfiguration` salva `openaiApiKey` e `localApiKey` in campi distinti in `context.globalState`, preservandoli nel cambio provider. | **`PASS`** |
| **TC-CFG-06** | Coerenza risoluzione `llmType` | `explainCodeCommand.js` risolve `"local"` in `LLMType.LOCAL` e `"openai"` / `"api"` in `LLMType.OPENAI`, eliminando il disallineamento originale. | **`PASS`** |
| **TC-INT-05** | Estensione retrocompatibile `LLMFactory.createLLM` | `createLLM(llmType, modelName, apiKey, options = {})` preserva l'arità `3` per compatibilità, supportando `options.endpointUrl` e il tap `AsyncLocalStorage` dei consumi HTTP. | **`PASS`** |
| **TC-E2E-02** | Esecuzione E2E con LLM Locali (Ollama & LM Studio) | Connessione e generazione spiegazioni JSON validate con successo sia su **Ollama** (`2938 ms`) sia su **LM Studio** (`5834 ms`), sul commit `d82ecc6`. | **`PASS`** |

---

## 3. Verbale di Esecuzione — Casi di Test CR1 (`test/cr1/llm-factory.test.cjs`)

| ID | Caso di Test | Evidenza Riscontrata | Stato |
|---|---|---|:---:|
| **TC-CR1-01** | Delegazione del planner a `LLMFactory.createLLM` | `createLLM` chiamata con `[LLMType.OPENAI, 'gpt-4o', 'mock-key']`; opzioni `ChatOpenAI` invariate (`temperature: 0`, `maxTokens: 10000`, `maxRetries: 5`); `withStructuredOutput` invocato con `{ strict: true }`; `syntaxCheckMessage === 'OK'`. | **`PASS`** |
| **TC-CR1-02** | Compatibilità `Explain Code` con `"openai"` e `"api"` | Entrambi i valori invocano il ramo OpenAI della factory, salvano la spiegazione in cache alla prima esecuzione e riusano la cache alla seconda senza nuove chiamate LLM. | **`PASS`** |
| **TC-CR1-03** | Segnalazione errori di invocazione modello | L'errore simulato `Mock model failure` viene notificato tramite `showErrorMessage` e propagato correttamente. | **`PASS`** |

---

## 4. Verbale di Esecuzione — Casi di Test CR2 (`test/cr2/*.test.*`)

| ID | Caso di Test | Evidenza Riscontrata | Stato |
|---|---|---|:---:|
| **TC-CR2-01** | Creazione client `LOCAL` con `baseURL` e fallback key | `baseURL` normalizzato a `'http://localhost:11434/v1'` e `apiKey` impostata a `'local-no-key'`. | **`PASS`** |
| **TC-CR2-02** | Preservazione token esplicito per server locale | `apiKey` `'lm-studio-token'` preservata per endpoint `'http://localhost:1234/v1'`. | **`PASS`** |
| **TC-CR2-03** | Validazione URL e nome modello (Factory + Webview) | URL vuoti, invalidi (`not-a-valid-url`), protocollo `ftp://` e nome modello vuoto vengono bloccati con errore senza alterare la configurazione salvata. | **`PASS`** |
| **TC-CR2-04** | Fallback JSON raw quando `json_schema` non è supportato | Al fallimento di `withStructuredOutput`, il planner invoca il client raw, rimuove i delimitatori ```` ```json ```` e valida con successo tramite Zod (`syntaxCheckMessage: 'OK'`). | **`PASS`** |
| **TC-CR2-05** | Separazione credenziali Cloud/Local e masking | Nessun passaggio della chiave OpenAI al server locale; `showConfig` maschera sempre le chiavi con `******`. | **`PASS`** |
| **TC-CR2-06** | Prompt di sicurezza per chiavi legacy locali | Mostra dialogo modale prima di usare una `apiKey` legacy non verificata in modalità locale (`Use as Local Key` / `Clear Key` / `Reconfigure TARS`). | **`PASS`** |
| **TC-CR2-07** | Semantica di `"Task Completed!"` e primo avvio | Primo avvio apre `Configure TARS` senza errori spurii; `"Task Completed!"` emesso solo a spiegazione completata, mai su errori di rete/URL/editor/output vuoto. | **`PASS`** |
| **TC-CR2-08** | Isolamento cache per modello/endpoint e filtro match | Risposte allucinate rifiutate e rimpiazzate se presenti nella vecchia cache; risposte parziali mostrano le sole decorazioni valide con warning senza essere salvate in cache. | **`PASS`** |
| **TC-CR2-09** | Collaudo E2E reale con Ollama e LM Studio | **Ollama** (`http://localhost:11434/v1`, `qwen2.5-coder:3b`, senza API key): `PASS` in `2938 ms` + verifica visuale in VS Code Extension Development Host.<br>**LM Studio** (`http://127.0.0.1:1234/v1`, `qwen2.5-coder-3b-instruct-mlx`): `PASS` in `5834 ms`.<br>Commit `d82ecc6`, 8 dicembre 2026. | **`PASS`** |

---

## 5. Verbale di Esecuzione — Casi di Test CR3 (`test/cr3/usage-dashboard.test.cjs`)

| ID | Caso di Test | Evidenza Riscontrata | Stato |
|---|---|---|:---:|
| **TC-CR3-01** | Comando `TARS: Show Usage Dashboard` e refresh all'apertura | Comando registrato e invocabile; pannello `"TARS Usage Dashboard"` aggiornato automaticamente ad ogni apertura e su comando `Refresh`. | **`PASS`** |
| **TC-CR3-02** | Raccolta token su output strutturati, zeri espliciti ed errori schema | Con `@langchain/openai` 0.4.9 e tap HTTP in `llmFactory.js`: catturati `inputTokens: 200`, `outputTokens: 50`, `cachedInputTokens: 40`; preservato `0` esplicito distinto da `null`; catturati `140 in / 15 out` anche su risposta fuori schema (`NOT_VALID_JSON_AT_ALL`) e su tool call non valide di `gpt-4-turbo` e `gpt-3.5-turbo`, segnalate con un messaggio d'errore esplicito. | **`PASS`** |
| **TC-CR3-03** | Richieste vs frammenti, esiti e durata media completate | Avvio senza editor ignorato; file con 2 funzioni registrato come 1 richiesta con `fragmentsTotal: 2`; verificati stati `completed`, `partial` e `failed`; durata media calcolata esclusivamente sulle richieste `completed` (`(1000 + 3000) / 2 = 2000 ms`, escludendo `partial` da `9000 ms` e `failed` da `500 ms`). | **`PASS`** |
| **TC-CR3-04** | Esclusione cache delle spiegazioni da chiamate LLM e costi | Richiesta interamente servita dalla cache registrata con `cachedFragments: 2`, `llmCalls: 0`, `inputTokens: 0`, `outputTokens: 0`, `estimatedCostUsd: 0`. | **`PASS`** |
| **TC-CR3-05** | Calcolo costi stimati, tariffe, modelli locali e totali parziali | Calcolo verificato su `gpt-4o` (`1M in` di cui `400k cached` + `200k out` = `$4.00`); modelli locali marcati `Not applicable (Local)`; consumi o tariffe mancanti marcati `Unavailable`; totale su storico incompleto marcato `(Partial)` con esposizione esplicita della tariffa usata (`openai:gpt-4o`). | **`PASS`** |
| **TC-CR3-06** | Grafici Input/Output Tokens (noti vs zero vs mancanti) | Entrambi i grafici renderizzano barre proporzionali per i valori positivi (`data-token-state="known"`), indicatore a linea zero per `0` (`data-token-state="zero"`) e slot tratteggiato `N/A` per i dati assenti (`data-token-state="missing"`). | **`PASS`** |
| **TC-CR3-07** | Assenza di codice, spiegazioni, prompt e credenziali nello storico | Verificata la serializzazione di `tarsUsageHistory`: nessun frammento di codice, descrizione, profilo ToM o API key presente; applicata whitelist rigorosa `ALLOWED_RECORD_KEYS`. | **`PASS`** |
| **TC-CR3-08** | Limite 50 richieste, persistenza al riavvio, concorrenza e reset | Su 55 scritture concorrenti vengono mantenute esattamente le ultime 50 (`req-55` .. `req-6`); dati integri su nuovo `ExtensionContext` post-riavvio; `clearUsageStats` azzera lo storico (`0 / 50`) e scarta richieste stale avviate prima del reset. | **`PASS`** |
| **TC-CR3-09** | Invarianza del risultato delle spiegazioni | Decorazioni e oggetti salvati nella cache delle spiegazioni risultano identici prima e dopo l'attivazione del tracciamento CR3. | **`PASS`** |

---

## 6. Log di Esecuzione della Suite Automatizzata Completa

Comando eseguito: `npm test` (include `pretest` con `eslint .` + tutte le 5 suite `node --test`). Suite rieseguita su Linux con Node.js v22 dopo la correzione della gestione delle tool call non valide.

```text
> tars@0.0.2 pretest
> npm run lint

✖ 20 problems (0 errors, 20 warnings)

> tars@0.0.2 test
> node --test test/baseline/baseline.test.js test/cr1/llm-factory.test.cjs test/cr2/local-llm.test.cjs test/cr2/cr2-regression.test.cjs test/cr3/usage-dashboard.test.cjs

✔ TARS Baseline Testing - Before Change (Unit & Architectural Checks) (10 subtests PASS)
✔ CR1 uses LLMFactory in the OpenAI explanation flow (4 subtests PASS)
✔ CR2 - Support for Local Open-Weight LLMs (4 subtests PASS)
✔ CR2 regression: provider credentials, validation, first launch, and outcome messages (8 subtests PASS)
✔ CR3 - Local Usage Statistics Dashboard, Token Capture, Cost Estimation & Regression (9 subtests PASS)

ℹ tests 38
ℹ suites 6
ℹ pass 38
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

---

## 7. Limitazioni Note e Osservazioni

1. **Disponibilità dei conteggi token sui runtime locali**: Alcuni server o versioni di modelli locali OpenAI-compatible potrebbero omettere l'oggetto `usage` o non riportare separatamente `prompt_tokens` e `completion_tokens`. Come previsto dai requisiti CR3, TARS non inventa né ricostruisce valori parziali dal solo totale: registra `null` e visualizza `N/A` sia in tabella sia nei grafici.
2. **Natura indicativa delle stime di costo**: I costi per i modelli cloud OpenAI sono stime locali basate sui token riportati dalle risposte HTTP e sul tariffario standard locale (`src/utils/pricing.js`, aggiornato a dicembre 2026). Non sostituiscono la fatturazione certificata del provider (che può includere sconti aziendali, Batch API o variazioni di listino future).
3. **Conteggio tentativi HTTP su retry interni**: Quando il client HTTP effettua retry automatici che restituiscono comunque un corpo JSON con `usage` prima del successo o del fallimento definitivo, il tap di trasporto aggrega tutti i token effettivamente consumati nell'invocazione.
