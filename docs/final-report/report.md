# Report Tecnico Finale — Manutenzione ed Evoluzione di TARS

**Università degli Studi di Salerno**  
**Corso di Laurea Magistrale in Informatica**  
**Insegnamento**: Ingegneria del Software – Tecniche Avanzate (ISTA)  
**Docente**: Prof. Andrea De Lucia  

**Progetto**: TARS — Intelligent Code Explanations for Visual Studio Code  
**Repository GitHub**: [https://github.com/Sxlvo/tars](https://github.com/Sxlvo/tars)  
**Autori**:
- **Salvatore Lepore** — Matricola `NF22500399` (`s.lepore11@studenti.unisa.it`)
- **Salvador Davide Passarelli** — Matricola `NF22500433` (`s.passarelli2@studenti.unisa.it`)

**Data di Consegna**: 26 Dicembre 2026  

---

## Indice

1. [Introduzione e Obiettivi del Progetto](#1-introduzione-e-obiettivi-del-progetto)
2. [Reverse Engineering e Architettura Originale](#2-reverse-engineering-e-architettura-originale)
3. [Baseline Testing — Before Change](#3-baseline-testing--before-change)
4. [Specifica delle Change Request (CR1, CR2, CR3)](#4-specifica-delle-change-request-cr1-cr2-cr3)
5. [Analisi d'Impatto (SIS, Propagazione e CIS)](#5-analisi-dimpatto-sis-propagazione-e-cis)
6. [Progettazione e Implementazione degli Interventi](#6-progettazione-e-implementazione-degli-interventi)
7. [Testing After-Change, Regressione e Validazione Criteri di Accettazione](#7-testing-after-change-regressione-e-validazione-criteri-di-accettazione)
8. [Workflow GitHub, Gestione Configurazione e Tracciabilità](#8-workflow-github-gestione-configurazione-e-tracciabilità)
9. [Limitazioni Note e Sviluppi Futuri](#9-limitazioni-note-e-sviluppi-futuri)
10. [Bilancio del Progetto](#10-bilancio-del-progetto)

---

## 1. Introduzione e Obiettivi del Progetto

**TARS** è un'estensione per Visual Studio Code che assiste lo sviluppatore nella comprensione del codice sorgente generando spiegazioni contestuali inline (tramite *Editor Decorations*). L'estensione combina:
- un agente basato su **LangGraph** e **LangChain** per la generazione strutturata delle spiegazioni;
- un modulo di **Theory of Mind (ToM)** e *Perspective Taking* che profila l'utente tramite un questionario iniziale per adattare stile, livello di dettaglio e tono delle spiegazioni;
- un sottosistema **RAG (Retrieval-Augmented Generation)** in memoria per arricchire il contesto con estratti della documentazione PDF di progetto e con i costrutti importati da altri file del workspace;
- una **cache locale** indicizzata tramite hash SHA-256 per riutilizzare spiegazioni già calcolate.

Il progetto di manutenzione ed evoluzione software condotto nell'ambito del corso di *Ingegneria del Software – Tecniche Avanzate* ha seguito un processo rigoroso strutturato in quattro Milestone (**M1–M4**):
1. **M1 — Reverse Engineering & Baseline**: ricostruzione dell'architettura originale tramite viste UML selettive e definizione/esecuzione di una suite di baseline (*Before Change*).
2. **M2 — Change Request Analysis & Approval**: formalizzazione di tre Change Request (**CR1**, **CR2**, **CR3**) ed esecuzione dell'Impact Analysis formale (identificazione di *Starting Impact Set*, *Ripple Effects* e *Candidate Impact Set*) prima di scrivere codice applicativo.
3. **M3 — Implementation & Testing**: implementazione incrementale delle tre CR, sviluppo di suite di test automatici unitari/d'integrazione ed esecuzione di prove End-to-End reali su server locali (**Ollama** e **LM Studio**), seguite da testing *After Change* e di *Regressione*.
4. **M4 — Validation & Final Documentation**: verifica puntuale di tutti i criteri di accettazione, aggiornamento della documentazione utente (`README.md`) e redazione del presente Report Tecnico Finale.

---

## 2. Reverse Engineering e Architettura Originale

L'attività di Reverse Engineering ([Issue #3](https://github.com/Sxlvo/tars/issues/3), documentata integralmente in [`docs/reverse-engineering/`](../reverse-engineering/README.md)) ha analizzato il sistema originale prima di qualunque modifica evolutiva, producendo tre viste UML validate localmente con PlantUML (`component-diagram.puml`, `class-diagram.puml`, `sequence-diagram.puml`).

### 2.1 Struttura e Responsabilità dei Componenti Originali

| Sottosistema | Sorgenti Principali | Responsabilità nel Sistema Originale |
|---|---|---|
| **Activation & Commands** | `extension.js`, `src/commands/explainCodeCommand.js` | Registra i 12 comandi VS Code originali; orchestra l'analisi dei costrutti dell'editor attivo, il recupero ToM/RAG/cache, l'invocazione dell'agente e l'applicazione delle decorazioni. |
| **Configurazione LLM** | `src/commands/configureTarsCommand.js` | Webview per selezionare un modello OpenAI predefinito e salvare `{ llmName, llmType: "openai", apiKey }` in `context.globalState`. |
| **Theory of Mind (ToM)** | `src/commands/tomCommand.js` | Webview con 7 domande di profilazione; salva la mappa `userMind` in `context.globalState`. |
| **Agente LangGraph** | `src/agent/agent.js`, `src/agent/agentState.js`, `src/agent/agentUtils.js` | Grafo a stati con due soli nodi attivi (`START -> plannerNode -> syntaxCheck`). I nodi di self-refinement (`critiqueNode`, `isCritiqueOK`, `isSyntaxOK`) sono presenti nel file ma commentati. |
| **Factory LLM** | `src/agent/llmFactory.js` | Oggetto `LLMFactory` con `createLLM(llmType, modelName, apiKey)` per `OPENAI` e `DEEPSEEK` (ramo `OLLAMA` commentato). Richiamata solo dal `critiqueNode` inattivo, **ignorata dal `planner`**. |
| **RAG & Costrutti** | `src/vectorDB/*.js`, `src/utils/constructsRetriever.js` | Indicizzazione PDF con `MemoryVectorStore` e `OllamaEmbeddings` (`mxbai-embed-large:335m-v1-fp16`); estrazione simboli tramite VS Code Symbol API. |
| **Cache & Decorazioni** | `src/utils/cache.js`, `src/utils/extensionUtils.js` | Cache persistente in `explanationCache.json` (SHA-256 di codice + profilo ToM) e rendering delle spiegazioni a lato delle righe di codice. |

### 2.2 Viste UML di Reverse Engineering (Sistema Originale)

#### Vista a Componenti ([`component-diagram.puml`](../reverse-engineering/component-diagram.puml))

![Componenti di TARS prima delle modifiche](../reverse-engineering/component-diagram.svg)

#### Vista delle Dipendenze LLM pre-CR1 ([`class-diagram.puml`](../reverse-engineering/class-diagram.puml))

![Dipendenze principali prima della CR1](../reverse-engineering/class-diagram.svg)

Gli elementi grigi sono presenti nel codice ma non usati.

#### Vista Dinamica di Generazione Spiegazione ([`sequence-diagram.puml`](../reverse-engineering/sequence-diagram.puml))

![Explain Code prima delle modifiche](../reverse-engineering/sequence-diagram.svg)

### 2.3 Criticità Architetturali Emerse dal Reverse Engineering

1. **Accoppiamento diretto nel Planner**: `planner()` istanziava direttamente `new ChatOpenAI(...)`, bypassando `LLMFactory` e duplicando i parametri di configurazione del modello.
2. **Disallineamento latente su `llmType`**: `configureTarsCommand.js` salvava `llmType: "openai"`, ma `explainCodeCommand.js` eseguiva `llmType === "api" ? LLMType.OPENAI : LLMType.OLLAMA`, passando erroneamente `LLMType.OLLAMA` allo stato dell'agente. Il bug non causava crash nel codice originale solo perché il `planner` ignorava `state["llmType"]`.
3. **Assenza di supporto a LLM locali per le spiegazioni**: Nessuna possibilità di configurare un `baseURL` OpenAI-compatible (Ollama, LM Studio) o di operare senza API key OpenAI.
4. **Chiave di cache priva dell'identità del modello**: La cache indicizzava solo `${sourceCode}${userMindString}`, rischiando di servire spiegazioni vecchie dopo un cambio di provider o modello.
5. **Assenza di osservabilità sui consumi**: Nessuna registrazione di esiti, latenze, utilizzo cache, token consumati o costi API stimati.

---

## 3. Baseline Testing — Before Change

Prima di intervenire sul codice ([Issue #4](https://github.com/Sxlvo/tars/issues/4)), la baseline è stata formalizzata in due documenti distinti:
- **Specifica**: [`docs/testing/before-change-test-specification.md`](../testing/before-change-test-specification.md) (25 casi di test distribuiti in 6 categorie: `TC-ENV`, `TC-VSC`, `TC-CFG`, `TC-TOM`, `TC-INT`, `TC-E2E`).
- **Esecuzione**: [`docs/testing/before-change-test-execution.md`](../testing/before-change-test-execution.md).

**Risultato della Baseline (`commit 6070062`)**: **22 PASS / 3 FAIL (88% di successo su 25/25 eseguiti)**, inclusa la validazione End-to-End reale con API OpenAI `gpt-4o`. I 3 `FAIL` documentavano in modo riproducibile altrettanti difetti/limiti preesistenti:
- `TC-ENV-03`: `eslint .` falliva con 1011 problemi perché analizzava il bundle minificato `dist/extension.js`;
- `TC-CFG-06`: disallineamento `"openai"` vs `"api"` nella risoluzione di `llmType`;
- `TC-E2E-02`: impossibilità di configurare ed eseguire modelli open-weight locali.

---

## 4. Specifica delle Change Request (CR1, CR2, CR3)

Le tre Change Request del progetto (descritte anche nel documento ufficiale [`docs/ISTA - Lepore Passarelli - Change Request.pdf`](../ISTA%20-%20Lepore%20Passarelli%20-%20Change%20Request.pdf)) sono state tracciate su GitHub come segue:

| ID | Issue GitHub | Titolo | Obiettivo Sintetico |
|---|---|---|---|
| **CR1** | [Issue #1](https://github.com/Sxlvo/tars/issues/1) | *Refactoring LLM Architecture* | Rimuovere la dipendenza diretta del `planner` da `ChatOpenAI`, centralizzando la creazione del client in `LLMFactory`, allineando `llmType` e preservando integralmente il comportamento OpenAI e gli output strutturati. |
| **CR2** | [Issue #2](https://github.com/Sxlvo/tars/issues/2) | *Support for Local Open-Weight LLMs* | Estendere la configurazione, la factory e l'agente per collegare TARS a server locali OpenAI-compatible (**Ollama**, **LM Studio**) con endpoint e modello configurabili, chiave locale opzionale, separazione delle credenziali e della cache, gestione errori e fallback per output strutturati. |
| **CR3** | [Issue #9](https://github.com/Sxlvo/tars/issues/9) | *Dashboard locale delle statistiche di utilizzo* | Introdurre il comando **`TARS: Show Usage Dashboard`** per consultare localmente le ultime 50 richieste di `Explain Code`: riepilogo esiti (`completed`, `partial`, `failed`), durate e durata media delle completate, modelli, frammenti da cache, grafici token di input/output (distinguendo valori noti, zero e mancanti), stima costi API con tariffe esplicitate e totali parziali, persistenza locale, privacy rigorosa e azzeramento. |

### 4.1 Approvazione delle Change Request

Il [documento delle Change Request](../ISTA%20-%20Lepore%20Passarelli%20-%20Change%20Request.pdf) è stato creato il 12 novembre 2026 ed è nel repository dal commit `db521d7` del 13 novembre. Il processo del corso prevede l'invio al docente e al tutor prima dell'implementazione.

| CR | Inviata a | Data di invio | Data di approvazione | Osservazioni ricevute | Riferimento (email o colloquio) |
|---|---|---|---|---|---|
| **CR1** | [da completare] | [da completare] | [da completare] | [da completare] | [da completare] |
| **CR2** | [da completare] | [da completare] | [da completare] | [da completare] | [da completare] |
| **CR3** | [da completare] | [da completare] | [da completare] | [da completare] | [da completare] |

---

## 5. Analisi d'Impatto (SIS, Propagazione e CIS)

Per ciascuna Change Request è stata svolta un'analisi d'impatto in Milestone M2, prima della relativa implementazione. Questa sezione descrive come si è arrivati ai componenti impattati; i dettagli sono nei tre documenti di analisi.

| CR | Data dell'analisi | Versione analizzata | Issue |
|---|---|---|---|
| **CR1** | 1 dicembre 2026 | `db521d7` | [#5](https://github.com/Sxlvo/tars/issues/5) |
| **CR2** | 6 dicembre 2026 | `d7d6b28`, con la CR1 integrata | [#6](https://github.com/Sxlvo/tars/issues/6) |
| **CR3** | 6 dicembre 2026 | `7ecb170`, con la CR1 integrata e prima della CR2 | [#10](https://github.com/Sxlvo/tars/issues/10) |

### 5.1 Processo Seguito

L'analisi è stata manuale, basata sulla lettura del codice e dei test. Per ogni CR sono stati svolti gli stessi passi:

1. **Individuare il punto di partenza (SIS).** Dalla richiesta si ricavano i file che contengono direttamente il comportamento da cambiare.
2. **Seguire le dipendenze.** A partire dal SIS si segue il percorso dei dati, sia in ingresso (dalla configurazione al modello) sia in uscita (dalla risposta alle decorazioni).
3. **Cercare gli effetti a catena (ripple effect).** Per ogni componente raggiunto ci si chiede se, dopo la modifica, ciò che riceve e ciò che restituisce restano validi.
4. **Fermare la propagazione.** Ci si ferma quando l'interfaccia verso il componente successivo resta invariata.
5. **Definire il CIS.** I componenti raggiunti si dividono in *da modificare* e *da verificare*.

Dopo l'implementazione il CIS è stato confrontato con i file effettivamente modificati (sezione 5.6).

### 5.2 Relazioni tra i Componenti

I diagrammi ricavati dal codice nella [sezione 2.2](#22-viste-uml-di-reverse-engineering-sistema-originale) sono stati la base per seguire le dipendenze: quello dei componenti mostra chi usa chi, quello delle classi il legame diretto tra planner e `ChatOpenAI`, quello di sequenza l'ordine delle chiamate. Il diagramma seguente riassume il percorso dei dati seguito nelle tre analisi.

```mermaid
flowchart LR
    CFG["Configurazione"] --> EXP["Explain Code"]
    EXP --> STA["Stato dell'agente"]
    STA --> PLN["Planner"]
    PLN --> FAC["LLMFactory"]
    PLN -- "spiegazioni" --> EXP
    EXP --> OUT["Cache e decorazioni"]
```

Nel sistema originale il collegamento tra planner e `LLMFactory` non era attivo: è quello introdotto dalla CR1.

### 5.3 CR1: dal Planner alla Conversione del Tipo

- **Partenza.** La richiesta riguarda la creazione del client: `agent.js`, che contiene il planner, e `llmFactory.js`, che deve fornire il client.
- **In ingresso.** La factory sceglie il client in base a `llmType`, che il planner originale ignorava. Risalendo il percorso si trova che la configurazione salva `"openai"`, mentre `explainCodeCommand.js` riconosce solo `"api"` e passa il tipo Ollama. Collegare il planner alla factory senza altre modifiche avrebbe quindi bloccato tutte le configurazioni OpenAI. **Effetto:** anche `explainCodeCommand.js` va modificato.
- **In uscita.** Il planner restituisce coppie `text` e `description`. Se lo schema resta lo stesso, controllo JSON, cache e decorazioni non cambiano. **La propagazione si ferma qui.**
- **Solo da verificare.** `configureTarsCommand.js` e `agentState.js`: il valore salvato e i campi dello stato vanno già bene se si corregge la conversione nel comando.

### 5.4 CR2: dalla Configurazione alla Cache

- **Partenza.** `configureTarsCommand.js`, dove l'utente sceglie il server, e `llmFactory.js`, che crea il client.
- **In ingresso.** L'indirizzo salvato deve arrivare alla factory. Passa da `explainCodeCommand.js`, `agentState.js` e `agent.js`, e nessuno dei tre aveva un campo per trasportarlo. **Effetto:** tutti e tre vanno modificati.
- **In uscita, il formato.** Un server locale può non accettare lo schema JSON richiesto con `strict: true`. **Effetto:** il planner deve avere un'alternativa che produca lo stesso formato.
- **In uscita, la cache.** La chiave comprendeva solo codice e profilo: cambiando modello si sarebbe rivista la spiegazione precedente. **Effetto:** cambia la chiave costruita da Explain Code, mentre `cache.js` può restare com'è.
- **Errori.** Con un server spento il comando proseguiva senza risposta e `extension.js` poteva mostrare «Task Completed!». **Effetto:** `extension.js` entra tra i file da verificare ed eventualmente adeguare.
- **Arresto.** Il formato delle spiegazioni resta compatibile, quindi decorazioni, questionario e RAG restano fuori dalle modifiche.

### 5.5 CR3: dalla Risposta del Modello alla Dashboard

- **Partenza.** `explainCodeCommand.js`, dove una richiesta inizia e finisce; `agent.js`, che riceve la risposta del modello; `package.json` ed `extension.js`, dove si registra il nuovo comando.
- **Il percorso dei consumi.** Il planner riceveva la risposta già interpretata, senza il conteggio dei token. Per portarlo alla dashboard serve un campo dedicato in `agentState.js`. **Effetto:** lo stato va modificato, lasciando invariato il campo delle spiegazioni.
- **La lettura dei token.** Una prova con cinque risposte simulate ha mostrato che `@langchain/openai` 0.4.9 perde gli zeri espliciti e può perdere i consumi se la risposta è fuori schema. **Effetto:** anche `llmFactory.js` è coinvolto, per leggere i consumi prima dell'interpretazione.
- **Interferenza con la CR2.** Le due CR intervengono sulla stessa factory e sullo stesso flusso. L'analisi ha quindi previsto di coordinarne l'interfaccia.
- **Parti nuove.** Storico, tariffe e dashboard non esistevano e diventano tre moduli separati.
- **Arresto.** La dashboard legge solo lo storico. Cache, decorazioni, configurazione, RAG e Theory of Mind sono da verificare, non da modificare.

### 5.6 Risultato: Componenti Previsti e Modificati

**SIS** = punto di partenza; **M** = previsto da modificare; **V** = previsto solo da verificare; **–** = fuori dal CIS. Il segno ✔ indica i file poi modificati davvero.

| Componente | CR1 | CR2 | CR3 |
|---|:---:|:---:|:---:|
| `src/agent/agent.js` | SIS, M ✔ | M ✔ | SIS, M ✔ |
| `src/agent/llmFactory.js` | SIS, V ✔ | SIS, M ✔ | M ✔ |
| `src/commands/explainCodeCommand.js` | M ✔ | M ✔ | SIS, M ✔ |
| `src/agent/agentState.js` | V | M ✔ | M ✔ |
| `src/commands/configureTarsCommand.js` | V | SIS, M ✔ | V |
| `extension.js` | – | V ✔ | SIS, M ✔ |
| `package.json` (comandi) | – | – | SIS, M ✔ |
| `src/utils/cache.js`, `src/utils/extensionUtils.js` | – | V | V |
| RAG e Theory of Mind | – | – | V |
| Storico, tariffe e dashboard (nuovi) | – | – | M ✔ |

Nessun file applicativo modificato era fuori dal CIS. Due file previsti solo da verificare sono stati modificati: `llmFactory.js` nella CR1, per il nome errato di un pacchetto, ed `extension.js` nella CR2, per la notifica finale.

### 5.7 Sintesi Comparativa di SIS, Ripple Effects e CIS

| CR | Documento d'Analisi | Starting Impact Set (SIS) | Principali Ripple Effects Individuati | Candidate Impact Set (CIS) |
|---|---|---|---|---|
| **CR1** | [`cr1-impact-analysis.md`](../impact-analysis/cr1-impact-analysis.md) | `src/agent/agent.js`, `src/agent/llmFactory.js` | Collegando il planner alla factory, il bug latente `llmType === "api"` in `explainCodeCommand.js` avrebbe fatto fallire tutte le configurazioni OpenAI salvate (`"openai"`). Necessario `await` su `createLLM()` e mantenimento di `withStructuredOutput(schema, { strict: true })`. | `src/agent/agent.js`, `src/commands/explainCodeCommand.js`, verifica di `llmFactory.js`, `configureTarsCommand.js`, `agentState.js`, più nuovi test `test/cr1/`. |
| **CR2** | [`cr2-impact-analysis.md`](../impact-analysis/cr2-impact-analysis.md) | `src/commands/configureTarsCommand.js`, `src/agent/llmFactory.js` | Propagazione di `endpointUrl` attraverso `explainCodeCommand` $\rightarrow$ `agentState` $\rightarrow$ `planner` $\rightarrow$ `LLMFactory` (`configuration.baseURL`); separazione delle credenziali cloud/local; inclusione di `llmType`, `endpointUrl` e `llmName` nella chiave di cache; fallback di parsing JSON per modelli locali senza `strict: true`; correzione della notifica `"Task Completed!"` su errori o primo avvio. | `configureTarsCommand.js`, `llmFactory.js`, `explainCodeCommand.js`, `agentState.js`, `agent.js`; verifica di `cache.js`, `extensionUtils.js` ed `extension.js`; test CR1, nuovi test `test/cr2/` e README. |
| **CR3** | [`cr3-impact-analysis.md`](../impact-analysis/cr3-impact-analysis.md) | `src/commands/explainCodeCommand.js`, `src/agent/agent.js`, `package.json`, `extension.js` | `withStructuredOutput` in `@langchain/openai` 0.4.9 nasconde i metadati se non si usa `includeRaw: true`, scarta gli zeri espliciti in `usage_metadata` e perde i token consumati se il JSON fallisce il parsing dello schema. Necessario intercettare `usage` dal trasporto HTTP in `llmFactory.js` in modo isolato per invocazione, propagare i consumi senza alterare `outputStructure`, distinguere `0` da `null` nei grafici/totali e serializzare scritture/reset su `globalState`. | `package.json`, `extension.js`, `explainCodeCommand.js`, `agent.js`, `agentState.js`, `llmFactory.js`, nuovi moduli `pricing.js`, `usageTracker.js`, `usageDashboardCommand.js`; verifica di `cache.js`, `extensionUtils.js`, configurazione, RAG e Theory of Mind; test CR1 e nuovi test `test/cr3/`. |

---

## 6. Progettazione e Implementazione degli Interventi

### 6.1 Implementazione di CR1 — Centralizzazione dell'Inizializzazione LLM
- **Refactoring del Planner (`src/agent/agent.js`)**: Rimossa l'istanziazione diretta di `new ChatOpenAI(...)`; il planner ottiene il client base invocando `await LLMFactory.createLLM(state["llmType"], state["modelName"], state["llmAPI"])` e vi applica lo schema Zod delle spiegazioni.
- **Allineamento Tipo Provider (`src/commands/explainCodeCommand.js`)**: Corretta la conversione della configurazione salvata affinché sia `"openai"` sia `"api"` risolvano coerentemente in `LLMType.OPENAI`.
- **Integrazione**: Sviluppata sul branch `cr1-refactoring` e integrata su `master` tramite [PR #11](https://github.com/Sxlvo/tars/pull/11) (`commit d7d6b28`).

### 6.2 Implementazione di CR2 — Supporto ai Modelli Open-Weight Locali
- **Configurazione Multi-Provider (`src/commands/configureTarsCommand.js`)**:
  - Introdotto nella Webview il selettore `Provider`: *OpenAI (Cloud)* vs *Local / OpenAI-compatible (Ollama, LM Studio)*.
  - Validazione rigorosa lato UI e backend (`validateConfigurationInput`): controllo protocollo `http://` o `https://` per `Endpoint URL`, obbligatorietà del `Model Name` locale e opzionalità del token locale (`localApiKey`).
  - **Separazione delle credenziali**: `openaiApiKey` e `localApiKey` vengono memorizzate separatamente per impedire che una chiave cloud venga accidentalmente inviata a un server locale durante il cambio provider; per eventuali chiavi legacy ambigue (`apiKey` su config locale) viene mostrata una finestra modale di conferma.
- **Estensione della Factory (`src/agent/llmFactory.js`)**: Aggiunto il caso `LLMType.LOCAL` (definito in `agentState.js`), che istanzia `ChatOpenAI` con `configuration: { baseURL: normalizedBaseUrl }` e placeholder `"local-no-key"` quando il server locale non richiede autenticazione (evitando la lettura implicita di `OPENAI_API_KEY` dall'ambiente).
- **Compatibilità Output Strutturati Locali (`src/agent/agent.js`)**: Per `LLMType.LOCAL` il planner invoca `client.withStructuredOutput(schema)` senza `{ strict: true }` e, qualora il modello/runtime locale non supporti `response_format`, esegue automaticamente un fallback sul client raw ripulendo blocchi Markdown e tag `<think>` (`cleanLLMAnswer`) e validando il JSON risultante con lo stesso schema Zod.
- **Cache Model-Aware e Gestione Esiti (`src/commands/explainCodeCommand.js`, `extension.js`)**:
  - Chiave di cache estesa a `${sourceCode}${userMindString}|${resolvedLLMType}|${normalizedEndpoint}|${llmName}`.
  - Verifica di corrispondenza effettiva (`getMatchingExplanations`) tra snippet restituiti dal modello e codice dell'editor, evitando di salvare in cache risposte allucinate o parziali.
  - `explainCodeCommand` restituisce un booleano d'esito a `extension.js`, così che `"Task Completed!"` venga mostrato solo a generazione realmente completata.

### 6.3 Implementazione di CR3 — Dashboard Locale delle Statistiche di Utilizzo
- **Cattura Affidabile dei Token (`src/agent/llmFactory.js`, `src/agent/agent.js`, `src/agent/agentState.js`)**:
  - In `llmFactory.js` è stato introdotto `runWithHttpUsageTap` basato su `AsyncLocalStorage` di Node.js: quando attivo, avvolge `fetch` clonando la risposta HTTP per leggere esclusivamente il campo `usage` prima del parsing di LangChain, mantenendo **inalterata** la firma a 3 argomenti `LLMFactory.createLLM(type, model, key)` per i chiamanti OpenAI.
  - In `agent.js` il planner combina `includeRaw: true` e il tap HTTP per popolare `usageCollector` / `usageMetadata` senza modificare `outputString` o `outputStructure`. Ciò garantisce: (a) lettura di `prompt_tokens`, `completion_tokens` e `prompt_tokens_details.cached_tokens`; (b) conservazione degli **zeri espliciti (`0`)** distinti da valori mancanti (`null`); (c) contabilizzazione dei token consumati anche quando una risposta fallisce la validazione dello schema JSON o attiva il fallback locale.
- **Tariffario e Stima Costi (`src/utils/pricing.js`)**:
  - Tabella tariffaria locale (`OPENAI_MODEL_PRICING`) con prezzi USD per milione di token (input ordinario, cached input del provider e output), identificativo tariffa, fonte e data di riferimento, con risoluzione automatica anche degli snapshot versionati (es. `gpt-4o-2024-11-20`).
  - Sottrazione dei token `cachedInputTokens` dal conteggio base `inputTokens` prima di applicare la tariffa dedicata, evitando doppi conteggi.
  - Classificazione basata sul provider configurato: per `local` il costo è `not_applicable`; per `openai` senza consumi completi o senza tariffa nota è `unavailable`; per richieste da cache (`llmCalls === 0`) è `$0.000000`.
- **Tracciamento, Privacy e Persistenza (`src/utils/usageTracker.js`, `src/commands/explainCodeCommand.js`)**:
  - Ogni avvio di `Explain Code` con un editor attivo registra **un'unica voce** al termine dell'esecuzione (anche in caso di errori pre-ciclo o di rete), classificata come `completed` (tutti i frammenti spiegati), `partial` (almeno un frammento spiegato prima di un errore o match parziale) o `failed` (nessun frammento spiegato).
  - I frammenti recuperati da `getCachedExplanation()` incrementano `cachedFragments` e aggiungono `0` chiamate LLM, `0` token e `$0` di costo.
  - Persistenza locale in `context.globalState` sotto la chiave `tarsUsageHistory` con limite scorrevole alle **ultime 50 richieste**, coda serializzata (`enqueueStorageOp`) per aggiornamenti ravvicinati e contatore di generazione per impedire che una richiesta avviata prima di un reset ripopoli lo storico azzerato.
  - **Privacy by design**: `buildUsageRecord` applica una whitelist rigorosa (`ALLOWED_RECORD_KEYS`), escludendo categoricamente codice sorgente, spiegazioni, prompt, risposte ToM e credenziali API.
- **Comando e Webview Dashboard (`src/commands/usageDashboardCommand.js`, `package.json`, `extension.js`)**:
  - Registrato il comando `tars.show-usage-dashboard` (**`TARS: Show Usage Dashboard`**), che aggiorna automaticamente i dati ad ogni apertura.
  - Visualizza: schede di riepilogo sulle ultime 50 richieste (esiti, durata media calcolata sulle sole richieste completate, frammenti da cache vs chiamate LLM, totali token e costo stimato totale con marcatura `(Partial)` quando incompleto), distribuzione dei modelli usati, **due grafici a barre** (*Input Tokens* e *Output Tokens*) con rappresentazione distinta per valori positivi, barra a `0` e indicatore tratteggiato `N/A` per dati mancanti, tabella dettagliata delle 50 richieste, box di trasparenza sulle tariffe applicate e pulsante **`Reset Statistics`** per l'azzeramento immediato.

### 6.4 Architettura Finale Evoluta (Post CR1 + CR2 + CR3)

```mermaid
flowchart TB
    EXP["Explain Code"] --> CACHE["Cache"]
    EXP --> AGT["Planner"]
    EXP --> TRK["Statistiche"]
    DSH["Dashboard"] --> TRK
    AGT --> FAC["LLMFactory"]
    FAC --> CLOUD["OpenAI"]
    FAC --> LOCAL["Server locale"]
    TRK --> PRC["Prezzi"]
```

Il diagramma mostra solo le parti toccate dalle tre CR. Configurazione, profilo utente e RAG restano collegati a `Explain Code` come nell'architettura originale.

### 6.5 Evoluzione dei Modelli di Design

I diagrammi delle classi e di sequenza dopo le modifiche, con il confronto rispetto a quelli del reverse engineering, sono in [`docs/design-evolution/`](../design-evolution/README.md).

- **Classi e dipendenze**: il planner dipende da `LLMFactory` e non crea più `ChatOpenAI`; tre moduli nuovi separano raccolta dei consumi, tariffe e visualizzazione.
- **Sequenza di `Explain Code`**: validazione della configurazione, cache distinta per modello, ripiego per i modelli locali e registrazione finale della richiesta.
- **Sequenza della dashboard**: legge lo storico senza passare dall'agente o dal modello.

---

## 7. Testing After-Change, Regressione e Validazione Criteri di Accettazione

L'intera documentazione di verifica post-intervento ([Issue #7](https://github.com/Sxlvo/tars/issues/7)) segue la strategia del [Test Plan](../testing/test-plan.md), che fissa criterio di adeguatezza, strumenti e approccio di regressione (*retest-all* per i test automatici). È articolata in tre deliverable:
1. [`docs/testing/after-change-test-specification.md`](../testing/after-change-test-specification.md)
2. [`docs/testing/after-change-test-execution.md`](../testing/after-change-test-execution.md)
3. [`docs/testing/regression-test-execution.md`](../testing/regression-test-execution.md)

### 7.1 Confronto Risultati Test Prima e Dopo le Modifiche

| Suite / Fase | Casi Specificati | Automatici (`npm test`) | PASS | FAIL | Non eseguiti | Note Principali |
|---|:---:|:---:|:---:|:---:|:---:|---|
| **Before-Change (Baseline M1)** | 25 | 10 + 1 E2E OpenAI | 22 (88%) | 3 | 0 | Rilevati bug `eslint dist/`, bug `llmType` e assenza LLM locali |
| **After-Change + Regressione (M3/M4)** | **46** (17 invariati, 8 aggiornati, 21 nuovi) | **38 test automatici**, prove in VS Code e prove con modelli locali | **44** | **1** | **1** | `0` errori lint, build dev/prod OK. `FAIL`: `TC-CFG-04`, difetto già presente nel codice originale. Non eseguito: `TC-E2E-01`, prova reale con OpenAI |

Dei 44 `PASS`, 42 sono verificati sulla versione finale. `TC-E2E-02` e `TC-CR2-09`, con Ollama e LM Studio, sono stati eseguiti dopo la CR2 e non ripetuti dopo la CR3. I 17 casi invariati sono elencati uno per uno nel [report di regressione](../testing/regression-test-execution.md).

**Prove con modelli reali.** Le esecuzioni documentate risalgono al 18 ottobre per OpenAI, sulla baseline, e all'8 dicembre per Ollama e LM Studio, sul commit `d82ecc6`. La ripetizione sulla versione finale va registrata nella [sezione 7 del Test Plan](../testing/test-plan.md#7-procedura-e-criteri).

### 7.2 Verifica Puntuale dei Criteri di Accettazione delle Tre Change Request

#### Validazione CR1 ([Issue #1](https://github.com/Sxlvo/tars/issues/1))
- [x] Il planner non inizializza più `ChatOpenAI` direttamente (`src/agent/agent.js`).
- [x] L'inizializzazione dei client LLM è centralizzata in `LLMFactory.createLLM` (`src/agent/llmFactory.js`).
- [x] Le funzionalità OpenAI esistenti e la compatibilità con gli output strutturati restano invariate (`test/cr1/llm-factory.test.cjs`).
- [x] Tutti i test automatici pertinenti e di regressione passano. La prova reale con OpenAI (`TC-E2E-01`) è da ripetere sulla versione finale.

#### Validazione CR2 ([Issue #2](https://github.com/Sxlvo/tars/issues/2))
- [x] TARS si connette a server LLM locali compatibili con OpenAI (**validato realmente con Ollama su `localhost:11434/v1` e LM Studio su `127.0.0.1:1234/v1`**).
- [x] L'utente può configurare Endpoint URL, Model Name e token locale opzionale dalla Webview `Configure Tars`.
- [x] Il supporto OpenAI cloud rimane pienamente disponibile e con credenziali isolate da quelle locali.
- [x] Gestione completa degli errori di configurazione, connessione e risposte non conformi, con cache separata per modello/endpoint.
- [x] Tutti i test pertinenti (`test/cr2/local-llm.test.cjs`, `test/cr2/cr2-regression.test.cjs`, `test/cr2/e2e_ollama.test.js`) passano.

#### Validazione CR3 ([Issue #9](https://github.com/Sxlvo/tars/issues/9))
- [x] Dashboard accessibile dalla Command Palette tramite **`TARS: Show Usage Dashboard`** con aggiornamento automatico all'apertura.
- [x] Richieste registrate con esito (`completed`, `partial`, `failed`), durata, durata media delle sole richieste completate, modello configurato e frammenti recuperati dalla cache.
- [x] Riepilogo e tabella calcolati sulle **ultime 50 richieste** conservate localmente in `context.globalState`, persistenti dopo il riavvio dell'estensione e azzerabili tramite `Reset Statistics`.
- [x] Nessuna memorizzazione di codice sorgente, spiegazioni, prompt o credenziali; nessuna funzione di esportazione fuori perimetro.
- [x] La raccolta delle statistiche non altera in alcun modo il risultato delle spiegazioni né le decorazioni nell'editor.
- [x] Token di input e output registrati senza perdite sugli output strutturati e rappresentati in grafici dedicati che distinguono valori noti, consumi pari a `0` e dati mancanti (`N/A`).
- [x] Costo stimato per richiesta e totale sulle richieste conservate calcolati con le tariffe applicabili (distinguendo input, cached input e output), esplicitando le tariffe usate e marcando come `(Partial)` i totali incompleti e come `Unavailable` / `Not applicable` i casi privi di dati o locali.
- [x] Il recupero dalla cache delle spiegazioni non incrementa il conteggio delle chiamate LLM, dei token o dei costi (`test/cr3/usage-dashboard.test.cjs`).

---

## 8. Workflow GitHub, Gestione Configurazione e Tracciabilità

Il lavoro del team è stato gestito sul repository GitHub [`Sxlvo/tars`](https://github.com/Sxlvo/tars) adottando una strutturazione disciplinata per Milestone, Issue tipizzate con label (`documentation`, `testing`, `analysis`, `change-request`), branch dedicati per le evoluzioni architetturali e messaggi di commit convenzionali (`docs:`, `refactor:`, `feat:`, `fix:`, `chore:`):

| Milestone | Issue & Pull Request Associate | Deliverable Principali nel Repository |
|---|---|---|
| **M1 — Reverse Engineering & Baseline** | Issue #3 (*Reverse Engineering & UML Validation*)<br>Issue #4 (*Baseline Testing — Before Change*) | `docs/reverse-engineering/*.puml`, `docs/reverse-engineering/README.md`<br>`docs/testing/before-change-test-specification.md`, `docs/testing/before-change-test-execution.md`, `test/baseline/*` |
| **M2 — Change Request Analysis & Approval** | Issue #5 (*CR1 Impact Analysis*)<br>Issue #6 (*CR2 Impact Analysis*)<br>Issue #10 (*CR3 Impact Analysis*) | `docs/impact-analysis/cr1-impact-analysis.md`<br>`docs/impact-analysis/cr2-impact-analysis.md`<br>`docs/impact-analysis/cr3-impact-analysis.md` |
| **M3 — Implementation & Testing** | Issue #1 & PR #11 (*CR1 Refactoring*)<br>Issue #2 (*CR2 Local Open-Weight LLMs*)<br>Issue #9 (*CR3 Usage Statistics Dashboard*)<br>Issue #7 (*After Change Testing & Regression*) | Codice evoluto in `src/` ed `extension.js`, `package.json`<br>Suite automatiche in `test/cr1/`, `test/cr2/`, `test/cr3/`<br>`docs/testing/after-change-test-specification.md`, `docs/testing/after-change-test-execution.md`, `docs/testing/regression-test-execution.md` |
| **M4 — Validation & Final Documentation** | Issue #8 (*Final Technical Report & Project Validation*) | `docs/final-report/report.md`<br>`README.md` aggiornato |

---

## 9. Limitazioni Note e Sviluppi Futuri

1. **Metadati di utilizzo dipendenti dal runtime locale**: Mentre le API cloud OpenAI restituiscono sistematicamente l'oggetto `usage` completo, alcuni server locali o adapter OpenAI-compatible possono omettere il conteggio dei token. La dashboard gestisce nativamente tale eventualità segnalando i valori mancanti come `N/A` senza alterare le medie o falsare gli zeri.
2. **Stime tariffarie indicative**: Le stime in USD nella dashboard riflettono il listino pubblico standard configurato in `src/utils/pricing.js` e i token osservati dall'estensione; non costituiscono rendicontazione contabile certificata del provider cloud.
3. **Sottosistema RAG e Self-Refinement**: Coerentemente con il perimetro delle tre Change Request, gli embeddings del modulo RAG opzionale restano gestiti dal componente originale `embeddingsModel.js` (fuori dal conteggio token delle spiegazioni di `Explain Code`) e il ciclo di auto-critica (`critiqueNode`), già disabilitato nel progetto originale, è stato mantenuto inattivo per preservare la baseline comportamentale e contenere latenza e consumo di token. Eventuali evoluzioni future potranno riattivare opzionalmente il nodo di critica tracciandone i consumi come invocazioni aggiuntive nello stesso `usageCollector` già predisposto.

---

## 10. Bilancio del Progetto

### 10.1 Sforzo Speso

Le ore non sono state registrate nel repository e vanno indicate dagli autori.

| Attività | Periodo documentato | Ore Lepore | Ore Passarelli |
|---|---|:---:|:---:|
| Comprensione e reverse engineering | 16 ottobre 2026 | [da completare] | [da completare] |
| Baseline testing | 18 ottobre 2026 | [da completare] | [da completare] |
| Definizione delle Change Request | 14 ottobre - 13 novembre 2026 | [da completare] | [da completare] |
| Analisi d'impatto | 1 - 6 dicembre 2026 | [da completare] | [da completare] |
| CR1: implementazione e test | 4 dicembre 2026 | [da completare] | [da completare] |
| CR2: implementazione e test | 7 - 8 dicembre 2026 | [da completare] | [da completare] |
| CR3: implementazione e test | [da completare] - 26 dicembre 2026 | [da completare] | [da completare] |
| Documentazione finale | 26 dicembre 2026 | [da completare] | [da completare] |
| **Totale** | | [da completare] | [da completare] |

I periodi derivano dalle date di commit, issue e documenti: indicano quando il lavoro è stato consegnato, non quanto è durato.

### 10.2 Bug Riscontrati

| Bug | Origine | Prima evidenza documentata | Soluzione |
|---|---|---|---|
| La configurazione salva `"openai"`, ma `Explain Code` riconosce solo `"api"` e passa il tipo Ollama. | Originale | Baseline, `TC-CFG-06` | CR1, `cf77b63` |
| Il codice importa `@langchain/OpenAI` invece di `@langchain/openai`: su un file system che distingue le maiuscole il modulo non viene trovato. | Originale | Modifica delle importazioni nella CR1 | CR1, `cf77b63` |
| `npm run lint` fallisce perché analizza anche il bundle in `dist/`. | Originale | Baseline, `TC-ENV-03` | `890e54a` |
| La cache ignora il modello: dopo un cambio può riproporre la spiegazione precedente. | Originale | Analisi d'impatto della CR2 | CR2, `e36d57e` |
| Dopo un errore il comando legge una risposta assente e può comunque mostrare «Task Completed!». | Originale | Analisi d'impatto della CR2 | `d82ecc6` |
| Una sola chiave salvata per entrambi i fornitori: la chiave OpenAI poteva arrivare al server locale. | Prima versione della CR2 | Commit di correzione | `d82ecc6`, credenziali separate |
| Una spiegazione estranea al codice poteva essere salvata in cache. | Originale | Commit di correzione | `890e54a` |
| LangChain perde gli zeri espliciti e i consumi delle risposte fuori schema. | Libreria `@langchain/openai` 0.4.9 | Prova simulata nell'analisi della CR3 | CR3, lettura di `usage` dalla risposta HTTP |
| Una risposta strutturata non valida produce un errore interno incomprensibile. | Prima versione della CR3 | Controllo finale | `9e99cee`, messaggio esplicito e test |
| `Show Tars Config` scrive la configurazione solo nella console di debug: l'utente non vede alcun messaggio. | Originale | Regressione, `TC-CFG-04` | Aperto |

**Problema aperto.** TARS chiede fino a 10.000 token di risposta. GPT-4 Turbo e GPT-3.5 Turbo ne accettano al massimo 4.096, quindi è probabile che rifiutino la richiesta. Il limite era già nel codice originale e il caso non è stato provato con una chiave reale.

### 10.3 Deviazioni dal Piano

| Previsto | Realizzato | Motivo |
|---|---|---|
| CR2 limitata a Ollama con un client dedicato, nella proposta iniziale del gruppo (14 ottobre). | Qualunque server compatibile con OpenAI, verificato con Ollama e LM Studio. | [da confermare] Lo stesso client `ChatOpenAI` serve entrambi i server cambiando indirizzo. |
| CR3 come nuova schermata di configurazione, nella proposta iniziale. | Dashboard delle statistiche ([Issue #9](https://github.com/Sxlvo/tars/issues/9), 9 novembre). La scelta del fornitore è entrata nella CR2. | [da completare] |
| `llmFactory.js` solo da verificare nella CR1. | Modificata l'importazione di `ChatOpenAI`. | Il nome del pacchetto aveva una maiuscola errata. |
| `extension.js` da verificare nella CR2, ed eventualmente adeguare. | Modificato. | `Explain Code` ora restituisce un esito che decide la notifica finale. |
| Test Plan prima della baseline, come indicato dal corso. | Strategia distribuita nelle specifiche e raccolta nel [Test Plan](../testing/test-plan.md) a fine progetto. | [da completare] |

Nelle tre CR, tutti i file applicativi in `src/` e `extension.js` modificati erano compresi nel rispettivo CIS.
