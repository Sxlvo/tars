# CR1 - Analisi d’impatto

**Progetto:** TARS  
**Attività:** [issue #5](https://github.com/Sxlvo/tars/issues/5) - analisi della [CR1, issue #1](https://github.com/Sxlvo/tars/issues/1)  
**Data:** 1 dicembre 2026  
**Versione analizzata:** commit [`db521d7`](https://github.com/Sxlvo/tars/tree/db521d7609763ca6b8443d04c750320ab707f067) di `master`.

L’analisi è basata sulla lettura del codice e dei test di questa versione. Non comprende l’implementazione della CR1 né nuovi test di funzionamento dell’estensione.

## 1. Cosa dobbiamo cambiare

Oggi `planner()` in `src/agent/agent.js` prepara la richiesta di spiegazione e inizializza direttamente `ChatOpenAI`, il client che comunica con OpenAI.

TARS contiene già `LLMFactory.createLLM()`, ma il planner non la usa. La factory è chiamata dalla funzione di critica, che non è attiva nel grafo.

Con CR1 il planner dovrà ottenere il client dalla factory. Il comportamento per l’utente dovrà restare uguale: stessi modelli OpenAI disponibili, stessi parametri e stesso formato delle spiegazioni. Il supporto ai modelli locali e la dashboard appartengono a CR2 e CR3.

## 2. Da dove parte l’analisi: SIS

Il **Starting Impact Set (SIS)** è l’insieme degli elementi da cui partiamo per cercare gli effetti della modifica.

| File | Perché è il punto di partenza |
| --- | --- |
| `src/agent/agent.js` | Contiene `planner()`, da cui eliminare l’inizializzazione diretta di `ChatOpenAI`. |
| `src/agent/llmFactory.js` | Contiene `createLLM()`, che dovrà fornire il client al planner. |

La presenza della factory nel SIS non significa che sia necessario modificarla: potrebbe già offrire ciò che serve.

## 3. Quali effetti si propagano alle altre parti

Sono stati seguiti due percorsi: le impostazioni che arrivano al planner e le spiegazioni che escono dal grafo.

### A. Il tipo di modello passato alla factory

Il percorso dei dati è:

```text
Configurazione salvata → comando Explain Code → stato dell’agente → planner → factory
```

Nel codice originale c’è questa incoerenza:

- `configureTarsCommand.js` salva `llmType: "openai"`.
- `explainCodeCommand.js` riconosce invece il valore `"api"`; per gli altri valori passa `LLMType.OLLAMA` all’agente.
- Il planner oggi ignora questo tipo e inizializza comunque `ChatOpenAI`.
- La factory usa invece il tipo per scegliere il client e il suo ramo Ollama è disabilitato.

**Conseguenza:** se colleghiamo il planner alla factory senza altri adeguamenti, una normale configurazione OpenAI viene interpretata come Ollama e la richiesta fallisce.

**Impatto:** occorre correggere anche la conversione del tipo in `src/commands/explainCodeCommand.js`. Questo è il principale **ripple effect**: una modifica al planner rende necessario intervenire su un altro componente collegato.

La soluzione minima è riconoscere correttamente `"openai"` nel comando, mantenendo compatibili le configurazioni già salvate e valutando anche il valore `"api"` già riconosciuto. In questo modo non serve cambiare la schermata di configurazione o la struttura dello stato.

### B. Il formato delle spiegazioni

Il percorso dei risultati è:

```text
Factory → planner → controllo JSON → comando → cache e decorazioni
```

Il planner richiede una risposta con questa forma:

```json
{ "results": [{ "text": "codice", "description": "spiegazione" }] }
```

La trasforma poi nell’array usato dal resto dell’estensione. Cambiare questo formato potrebbe compromettere il controllo JSON, la cache e la visualizzazione delle spiegazioni.

**Impatto:** il planner dovrà continuare ad applicare lo stesso schema tramite `withStructuredOutput(schema, { strict: true })`. La factory può restituire il client base, senza conoscere lo schema delle spiegazioni. Il planner dovrà attendere il risultato di `createLLM()`, che è asincrona.

**Dove si ferma la propagazione:** mantenendo invariati i risultati del grafo, non emerge la necessità di modificare cache e decorazioni. Andranno però verificate dopo il refactoring.

### C. I test da aggiornare o aggiungere

La suite `test/baseline/baseline.test.js` contiene un controllo che dimostra l’errore originale sul tipo di modello (`TC-CFG-06`). Non dimostra che la conversione sia corretta dopo CR1. Un altro controllo (`TC-INT-05`) verifica soltanto che la factory accetti tre argomenti, non che il planner la utilizzi.

**Impatto:** serviranno verifiche specifiche del nuovo collegamento e della conversione del tipo. I risultati storici before-change restano documentazione della versione originale e non devono essere riscritti come risultati del sistema modificato.

## 4. Cosa dovremo verificare dopo la modifica

- Il planner usa la factory e non inizializza direttamente `ChatOpenAI`.
- Una configurazione OpenAI già salvata raggiunge il ramo corretto della factory.
- Restano invariati modello, API key e parametri: `temperature: 0`, `maxTokens: 10000`, `maxRetries: 5`.
- Una risposta valida attraversa planner e controllo JSON e produce gli stessi campi `text` e `description`.
- I risultati continuano a essere utilizzabili da cache e decorazioni. Le prove del nuovo percorso devono includere un caso senza risultato già in cache.
- Gli errori della factory e del modello vengono verificati, distinguendo eventuali regressioni dai difetti già presenti.
- Non vengono attivati modelli locali o il nodo di critica.

Queste sono verifiche previste, non risultati già ottenuti. Planner e factory usano già gli stessi parametri OpenAI: la lettura del codice non indica la necessità di cambiarli.

## 5. Risultato dell’analisi: CIS

Il **Candidate Impact Set (CIS)** raccoglie gli elementi individuati come potenzialmente interessati. Distinguiamo gli interventi necessari dai componenti che potrebbero restare invariati. La lista effettiva dei file modificati sarà confermata durante l’implementazione.

| File | Effetto individuato | Intervento previsto nella soluzione minima |
| --- | --- | --- |
| `src/agent/agent.js` | Il planner deve ottenere il client dalla factory. | **Modificare** l’inizializzazione; conservare schema, prompt e risultati. |
| `src/agent/llmFactory.js` | Diventa il punto usato dal planner per inizializzare il client. | **Verificare** il client restituito. L’interfaccia attuale può essere riutilizzata. |
| `src/commands/explainCodeCommand.js` | Passa un tipo incoerente con la configurazione OpenAI. | **Modificare** la conversione di `llmType`. |
| `src/commands/configureTarsCommand.js` | Produce il valore `"openai"` già salvato dagli utenti. | **Verificare** la compatibilità; non serve modificarlo se si corregge la conversione nel comando. |
| `src/agent/agentState.js` | Trasporta il tipo e i parametri del modello. | **Verificare** i valori; i campi necessari sono già presenti. |

Gli ultimi due file restano nel perimetro di controllo del CIS, ma non sono modifiche obbligatorie. I test del percorso cambiato sono ulteriori artefatti da adeguare o aggiungere.

**Esito:** nella soluzione minima, le modifiche applicative individuate riguardano il planner e il comando di spiegazione. La factory può essere riutilizzata. Non emerge la necessità di modificare ToM, RAG, cache, decorazioni o comandi VS Code, purché i dati in ingresso e le spiegazioni restino invariati.

L’analisi si conclude con questo CIS. La revisione, l’implementazione e i test successivi restano da svolgere; i risultati andranno poi integrati nel report finale previsto dalla [issue #8](https://github.com/Sxlvo/tars/issues/8).

## Riferimenti al codice e alla documentazione

Tutti i collegamenti ai file si riferiscono alla versione analizzata:

- [Planner, schema e grafo - `src/agent/agent.js`](https://github.com/Sxlvo/tars/blob/db521d7609763ca6b8443d04c750320ab707f067/src/agent/agent.js#L13-L31).
- [Factory - `src/agent/llmFactory.js`](https://github.com/Sxlvo/tars/blob/db521d7609763ca6b8443d04c750320ab707f067/src/agent/llmFactory.js#L8-L35).
- [Conversione del tipo - `src/commands/explainCodeCommand.js`](https://github.com/Sxlvo/tars/blob/db521d7609763ca6b8443d04c750320ab707f067/src/commands/explainCodeCommand.js#L104-L112).
- [Configurazione salvata - `src/commands/configureTarsCommand.js`](https://github.com/Sxlvo/tars/blob/db521d7609763ca6b8443d04c750320ab707f067/src/commands/configureTarsCommand.js#L21-L29).
- [Stato e tipi - `src/agent/agentState.js`](https://github.com/Sxlvo/tars/blob/db521d7609763ca6b8443d04c750320ab707f067/src/agent/agentState.js#L3-L24).
- [Test baseline](https://github.com/Sxlvo/tars/blob/db521d7609763ca6b8443d04c750320ab707f067/test/baseline/baseline.test.js), [documentazione before-change](https://github.com/Sxlvo/tars/tree/db521d7609763ca6b8443d04c750320ab707f067/docs/testing) e [reverse engineering](https://github.com/Sxlvo/tars/tree/db521d7609763ca6b8443d04c750320ab707f067/docs/reverse-engineering).
