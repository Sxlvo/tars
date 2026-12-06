# CR2 - Analisi d’impatto del supporto ai modelli locali

**Progetto** TARS · **Data** 6 dicembre 2026  
**Attività** [Issue #6](https://github.com/Sxlvo/tars/issues/6) · **Requisiti** [Issue #2](https://github.com/Sxlvo/tars/issues/2)  
**Versione analizzata** [`master` al commit `d7d6b28`, dopo l’integrazione della CR1](https://github.com/Sxlvo/tars/tree/d7d6b28aee38fbbaedbc6915a0f363f5083641db).

## 1. Obiettivo e punto di partenza

L’utente deve poter scegliere l’indirizzo e il modello di un server locale che espone un’API compatibile con OpenAI. Il percorso OpenAI esistente deve continuare a funzionare con le configurazioni già salvate. La issue richiede di gestire gli errori di configurazione e connessione e di verificare l’integrazione con Ollama e LM Studio.

Dopo la CR1, Explain Code passa sempre `LLMType.OPENAI` all’agente e il planner ottiene il client da `LLMFactory`. Questo permette di aggiungere il supporto locale partendo dalla configurazione e dalla factory. Il RAG usa già Ollama per gli embeddings, che servono a cercare documenti. La CR2 riguarda il modello che **scrive le spiegazioni**. [Explain Code](https://github.com/Sxlvo/tars/blob/d7d6b28/src/commands/explainCodeCommand.js#L103-L113) · [Planner](https://github.com/Sxlvo/tars/blob/d7d6b28/src/agent/agent.js#L12-L25) · [Embeddings](https://github.com/Sxlvo/tars/blob/d7d6b28/src/vectorDB/embeddingsModel.js)

## 2. Starting Impact Set (SIS)

Il SIS contiene i due punti da cui parte la modifica.

| File | Motivo |
| --- | --- |
| `src/commands/configureTarsCommand.js` | La schermata offre solo modelli OpenAI predefiniti e richiede una chiave. Qui vanno introdotte la scelta della modalità e le impostazioni del server locale. |
| `src/agent/llmFactory.js` | `createLLM()` riceve tipo, modello e chiave. È il punto in cui inizializzare il client con l’indirizzo locale configurato. |

[Schermata e salvataggio](https://github.com/Sxlvo/tars/blob/d7d6b28/src/commands/configureTarsCommand.js) · [Factory](https://github.com/Sxlvo/tars/blob/d7d6b28/src/agent/llmFactory.js#L8-L35)

## 3. Dipendenze ed effetti a catena

L’analisi segue i dati dalla schermata di configurazione al client e poi la risposta fino alle decorazioni. Per ogni passaggio confronta i dati disponibili oggi con quelli che serviranno alla CR2.

```text
Configurazione salvata → Explain Code → stato LangGraph → planner → factory → server
Risposta del server → planner → controllo JSON → Explain Code → cache e decorazioni
```

1. **Trasmissione dell’indirizzo.** Salvare l’endpoint non basta. Explain Code oggi seleziona sempre OpenAI e lo stato non ha un campo per l’indirizzo. Nella soluzione considerata, il comando seleziona la modalità, lo stato trasporta l’URL e il planner lo passa alla factory. Le configurazioni OpenAI già salvate, prive di endpoint, devono continuare a usare il percorso originale. La factory può riutilizzare `ChatOpenAI` con `configuration.baseURL` nella modalità locale. Per un server locale senza autenticazione, il client può ricevere un valore fittizio esplicito, così da evitare il recupero della chiave cloud dall’ambiente. URL mancanti o non validi vanno segnalati prima di inviare la richiesta. [Stato](https://github.com/Sxlvo/tars/blob/d7d6b28/src/agent/agentState.js#L3-L24) · [URL personalizzati in LangChain](https://docs.langchain.com/oss/javascript/integrations/chat/openai#custom-urls)

2. **Formato delle spiegazioni.** Il planner richiede `{ results: [{ text, description }] }` con `withStructuredOutput(..., { strict: true })`. La compatibilità con `/v1/chat/completions` da sola non garantisce che una combinazione di server e modello accetti lo schema o lo rispetti. Per i modelli locali va verificato il supporto a `response_format` con JSON Schema. Se serve un metodo diverso, va provato e validato con lo stesso schema. Il percorso OpenAI conserva le opzioni attuali. Conservare `outputStructure` permette alle decorazioni di continuare a leggere i medesimi campi. [Planner e controllo JSON](https://github.com/Sxlvo/tars/blob/d7d6b28/src/agent/agent.js) · [Ollama](https://docs.ollama.com/api/openai-compatibility) · [LM Studio](https://lmstudio.ai/docs/developer/openai-compat/structured-output)

3. **Cache dopo il cambio di modello.** Oggi lettura e scrittura usano una chiave composta da codice e profilo. Se l’utente cambia modello o server, Explain Code può quindi mostrare una spiegazione precedente e saltare la nuova chiamata. La soluzione candidata è usare una chiave condivisa tra lettura e scrittura che includa anche modalità, endpoint normalizzato e modello, tenendo fuori le credenziali. Il modulo `cache.js` può continuare a memorizzare le stesse spiegazioni. Le vecchie voci senza l’identità del modello vanno considerate nella scelta della strategia di compatibilità. [Accesso alla cache](https://github.com/Sxlvo/tars/blob/d7d6b28/src/commands/explainCodeCommand.js#L92-L118) · [Persistenza della cache](https://github.com/Sxlvo/tars/blob/d7d6b28/src/utils/cache.js)

4. **Errori e notifica finale.** La schermata registra il salvataggio nella callback della webview. Alla prima configurazione il comando può rileggere i dati prima che l’utente li salvi. Inoltre, se l’agente fallisce, il `catch` attuale è seguito da una lettura di `agentResponse.outputStructure` anche quando `agentResponse` manca. Questi punti diventano rilevanti con un server locale spento, un modello inesistente o una risposta incompatibile. Va definito come interrompere correttamente il flusso senza scrivere un risultato fallito in cache. Il chiamante in `extension.js` va verificato perché mostra «Task Completed!» quando il comando termina normalmente. [Configurazione](https://github.com/Sxlvo/tars/blob/d7d6b28/src/commands/configureTarsCommand.js#L7-L37) · [Comando](https://github.com/Sxlvo/tars/blob/d7d6b28/src/commands/explainCodeCommand.js#L103-L118) · [Notifica finale](https://github.com/Sxlvo/tars/blob/d7d6b28/extension.js#L17-L21)

## 4. Evidenze e verifiche previste

Con `@langchain/openai` 0.4.9, la versione fissata nel [lockfile](https://github.com/Sxlvo/tars/blob/d7d6b28/package-lock.json), una prova con `fetch` simulato ha confermato che `configuration.baseURL` indirizza la richiesta a `/v1/chat/completions`, invia il modello e lo schema JSON e restituisce il risultato atteso. La prova non ha contattato server reali.

- **Con mock:** verificare configurazioni OpenAI già salvate, indirizzo e modello locali, assenza di riuso della chiave cloud, separazione della cache, errori comprensibili e risposte malformate. Aggiornare le aspettative dei [test CR1](https://github.com/Sxlvo/tars/blob/d7d6b28/test/cr1/llm-factory.test.cjs) se cambia l’interfaccia della factory, mantenendo la copertura del percorso OpenAI.
- **Con server reali durante il collaudo CR2:** provare Ollama (`http://localhost:11434/v1`) e LM Studio (`http://localhost:1234/v1`), registrando versione e modello usato. Eseguire Explain Code con cache vuota e verificare che la spiegazione strutturata appaia nell’editor. Queste prove sono da svolgere nella fase di implementazione. [Test e regressione, issue #7](https://github.com/Sxlvo/tars/issues/7)

## 5. Candidate Impact Set (CIS)

Il CIS raccoglie i componenti raggiunti dall’analisi. La colonna «Intervento» indica la previsione per la soluzione considerata.

| File o area | Intervento |
| --- | --- |
| `configureTarsCommand.js`, `llmFactory.js` | **Modificare** la configurazione delle due modalità e la creazione del client. |
| `explainCodeCommand.js` | **Modificare** selezione del provider, passaggio dell’URL, identità della cache e gestione degli esiti. |
| `agentState.js`, `agent.js` | **Modificare** il passaggio dell’endpoint alla factory. Verificare il metodo per ottenere le risposte strutturate. |
| `cache.js`, `extensionUtils.js`, `extension.js` | **Verificare** il riuso della cache, le decorazioni e la notifica finale. Adeguare `extension.js` se cambia il modo in cui Explain Code comunica l’errore. |
| Test CR1, nuovi test CR2 e README | **Aggiornare** le verifiche di regressione e documentare la configurazione e le combinazioni effettivamente collaudate. |

La propagazione termina al formato delle spiegazioni. Se `outputStructure` resta compatibile, il questionario e il recupero documentale possono restare fuori dalle modifiche. Questo CIS è il risultato della #6. La sua sintesi confluirà nel [report finale, issue #8](https://github.com/Sxlvo/tars/issues/8).
