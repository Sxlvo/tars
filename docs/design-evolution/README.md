# Evoluzione del design di TARS

Questo documento mostra come sono cambiati i modelli estratti durante il [reverse engineering](../reverse-engineering/README.md) dopo CR1, CR2 e CR3. Le viste descrivono il codice al commit [`9e99cee`](https://github.com/Sxlvo/tars/tree/9e99cee009e67c1dda3f9d8e8acc595f2f3b3678).

I diagrammi sono stati ricavati dal codice finale, dopo l'implementazione. Sono volutamente semplificati: ogni riquadro è una funzione, un modulo o una libreria, non una classe JavaScript.

| Vista | Prima | Dopo |
| --- | --- | --- |
| Classi e dipendenze | [class-diagram.puml](../reverse-engineering/class-diagram.puml) | [class-diagram-after.puml](class-diagram-after.puml) |
| Sequenza di Explain Code | [sequence-diagram.puml](../reverse-engineering/sequence-diagram.puml) | [sequence-explain-after.puml](sequence-explain-after.puml) |
| Sequenza della dashboard | Non esisteva | [sequence-dashboard.puml](sequence-dashboard.puml) |
| Componenti | [component-diagram.puml](../reverse-engineering/component-diagram.puml) | [Report finale, sezione 6.4](../final-report/report.md#64-architettura-finale-evoluta-post-cr1--cr2--cr3) |

## Classi e dipendenze

![Diagramma delle classi dopo le tre Change Request](class-diagram-after.svg)

| CR | Cosa cambia nel modello | Perché |
| --- | --- | --- |
| CR1 | Sparisce la dipendenza `planner → ChatOpenAI`. Compare `planner → LLMFactory`. | La creazione del client sta in un solo punto. Per aggiungere un fornitore si interviene sulla factory. |
| CR2 | `agentState` riceve `endpointUrl`. `createLLM()` riceve `options`. La configurazione espone `validateConfigurationInput()`. | L'indirizzo del server deve arrivare dalla schermata alla factory. La stessa validazione serve al salvataggio e all'avvio di Explain Code. |
| CR3 | Nascono `usageTracker.js`, `pricing.js` e `usageDashboardCommand.js`. `agentState` riceve `usageMetadata` e `usageCollector`. La factory espone `runWithHttpUsageTap()`. | Raccolta, calcolo dei costi e visualizzazione restano separati. I consumi viaggiano su campi propri, quindi il formato delle spiegazioni non cambia. |

`createLLM()` conserva i tre parametri originali: `options` è facoltativo. Per questo i test della baseline sulla factory restano validi.

Per restare leggibile, il diagramma mostra solo le dipendenze principali. I nomi completi e i campi aggiunti sono nella tabella qui sopra. `critiqueNode`, inattivo, non è disegnato.

## Sequenza di Explain Code

![Sequenza di Explain Code dopo le tre Change Request](sequence-explain-after.svg)

Il diagramma mostra il percorso riuscito e omette profilo utente, RAG, controllo della sintassi e visualizzazione, che le CR non hanno cambiato. Rispetto alla sequenza originale:

- **CR1.** Il planner chiede il client a `LLMFactory` (passi 4-5) invece di crearlo.
- **CR2.** La configurazione viene validata prima di chiamare il modello (passo 1). La chiave della cache comprende fornitore, endpoint e modello (passo 2). Entrano in cache solo le spiegazioni che corrispondono al codice (passo 9).
- **CR3.** I consumi vengono letti da una copia della risposta HTTP (passo 7). Ogni avvio produce una sola registrazione (passo 10).

Due comportamenti della CR2 non sono disegnati. Se un modello locale non riesce a produrre l'output strutturato, il planner riprova senza schema e valida il testo ricevuto. Se qualcosa fallisce, `explainCodeCommand` restituisce `false` e «Task Completed!» non compare; la richiesta viene registrata comunque.

Il diagramma originale ometteva la cache. Qui compare perché CR2 ne cambia la chiave e CR3 ne conta gli utilizzi.

## Sequenza della dashboard

![Sequenza della dashboard di utilizzo](sequence-dashboard.svg)

La dashboard legge soltanto lo storico. Non chiama il modello e non passa dall'agente, quindi aprirla non può influire sulle spiegazioni. Una richiesta avviata prima dell'azzeramento non viene salvata quando termina.

## Verifica ed esportazione

I sorgenti sono i tre file `.puml`; gli `.svg` sono generati da questi e servono a leggere i diagrammi su GitHub. La sintassi è stata controllata con PlantUML 1.2026.2.

```bash
plantuml -checkonly docs/design-evolution/*.puml
plantuml -tsvg docs/design-evolution/*.puml
```
