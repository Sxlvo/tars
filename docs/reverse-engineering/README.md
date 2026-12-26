# Architettura originale di TARS

Le tre viste rappresentano il codice attuale, prima di CR1 e CR2. Sono selettive: mostrano le responsabilita principali senza riprodurre ogni funzione o chiamata. I nomi abbreviati dei componenti sono associati ai sorgenti nella tabella seguente. Nessuna classe applicativa e stata inventata.

## Component Diagram

![Componenti di TARS prima delle modifiche](component-diagram.svg)

[component-diagram.puml](component-diagram.puml) contiene **sei componenti**. I comandi registrati in `extension.js` usano configurazione, profilo utente (Theory of Mind), RAG e agente. Il planner crea direttamente `ChatOpenAI`.

Sono omessi `LLMFactory`, che si vede nella vista successiva, cache, librerie interne e servizi esterni. Configurazione e profilo sono salvati in `context.globalState` come `tarsConfiguration` e `userMind`; il comando li legge e li passa all'agente. RAG usa `MemoryVectorStore` e `OllamaEmbeddings` locale, non Chroma.

## Class Diagram

![Dipendenze principali prima della CR1](class-diagram.svg)

[class-diagram.puml](class-diagram.puml) mostra solo le dipendenze interessate da CR1. I riquadri non sono classi applicative: `planner()` e `critiqueNode()` sono funzioni di `agent.js`, `LLMFactory` è un oggetto letterale e `ChatOpenAI` viene da una libreria.

Il planner costruisce direttamente `ChatOpenAI`. Soltanto `critiqueNode()` chiama la factory, ma il nodo non è collegato al grafo. Sono omessi `agentState`, che trasporta `modelName`, `llmType` e `llmAPI`, e il modulo di configurazione.

## Sequence Diagram

![Explain Code prima delle modifiche](sequence-diagram.svg)

[sequence-diagram.puml](sequence-diagram.puml) usa **quattro partecipanti** e mostra il percorso riuscito con editor attivo, configurazione e profilo già salvati e cache assente. `Planner` riassume il grafo compilato e le funzioni interne di `agent.js`, compreso il client `ChatOpenAI`.

Sono omessi apertura delle webview, gestione errori, cache, controllo della sintassi, dettagli del prompt e indicizzazione PDF. La cache viene controllata dopo il retrieval; se la spiegazione è presente, evita la generazione LLM. Non è rappresentato alcun ciclo di self-refinement, perché non è attivo.

## Precisazioni sul codice originale

- Il grafo registra `plannerNode` e `syntaxCheck`, collegati da `START -> plannerNode -> syntaxCheck`. Critica e archi condizionali sono commentati; non e dichiarato un arco finale esplicito verso `END`.
- Il planner usa `withStructuredOutput(schema, {strict: true})` senza selezionare esplicitamente il metodo. L'oggetto atteso contiene `results`, array di coppie `text` e `description`; il planner serializza l'array e `syntaxCheckNode()` esegue il parsing JSON.
- La configurazione salva `llmType: "openai"`, ma il comando confronta il valore con `"api"`: lo stato riceve quindi `LLMType.OLLAMA`. Il planner attuale ignora tale campo e crea comunque `ChatOpenAI`.
- La factory gestisce `OPENAI` e `DEEPSEEK` con `ChatOpenAI`, senza endpoint personalizzato. Il caso `OLLAMA` e commentato. La funzione `initializeOllamaModel()` non e chiamata dal percorso attivo; `MyCustomChatModel` per Hugging Face e anch'essa scollegata e omessa dalla vista CR1.
- ToM e un questionario locale, senza una propria chiamata LLM. Il profilo viene incluso nel prompt del planner.
- Il RAG indicizza PDF con un comando separato. Usa embeddings `mxbai-embed-large:335m-v1-fp16` su `http://localhost:11434` e un archivio volatile in memoria; la ricerca effettiva restituisce fino a tre risultati.

## Tracciabilita

Repository root: Sxlvo/tars

| Elemento | Sorgenti rispetto alla radice |
| --- | --- |
| VS Code / Commands | `extension.js`, `src/commands/explainCodeCommand.js` |
| Configurazione LLM | `src/commands/configureTarsCommand.js` |
| Theory of Mind | `src/commands/tomCommand.js` |
| Agent / Planner / critica | `src/agent/agent.js` |
| Stato e tipi LLM | `src/agent/agentState.js` |
| LLMFactory | `src/agent/llmFactory.js` |
| ChatOpenAI | Libreria `@langchain/openai`, importata da agente e factory |
| RAG | `src/vectorDB/vectorRetriever.js`, `src/vectorDB/vectorStore.js`, `src/vectorDB/embeddingsModel.js`, `src/commands/indexProjectDocumentsCommand.js` |
| Estrazione e visualizzazione sintetizzate | `src/utils/constructsRetriever.js`, `src/utils/extensionUtils.js` |
| Cache omessa dalle viste | `src/utils/cache.js` |

## Impaginazione e verifica

Colori sobri, nomi brevi e identificatori univoci. Le viste statiche si leggono dall'alto verso il basso; la sequenza usa l'ordine temporale verticale UML. Le viste sono pensate per essere inserite singolarmente in una pagina A4 orizzontale, esportate in SVG e scalate mantenendo le proporzioni.

Verifica locale con PlantUML 1.2026.2:

```bash
java -jar /private/tmp/tars-plantuml-1.2026.2.jar -checkonly docs/reverse-engineering/*.puml
```

Per esportare con un'installazione PlantUML disponibile:

```bash
plantuml -tsvg docs/reverse-engineering/*.puml
```

La verifica e il rendering di controllo vengono eseguiti localmente, senza inviare i diagrammi a servizi esterni. Gli output di controllo sono temporanei; i file versionabili sono i tre `.puml`, gli `.svg` generati da questi e questo README. Il codice applicativo non viene modificato.
