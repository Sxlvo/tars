const { END, START } = require("@langchain/langgraph");
const { StateGraph } = require("@langchain/langgraph");
const { ChatPromptTemplate } = require("@langchain/core/prompts");
const { LLMFactory, runWithHttpUsageTap } = require("./llmFactory");
const { PLANNING_SYSTEM_PROMPT, CRITIQUE_SYSTEM_PROMPT } = require("./agentUtils.js");
const { doubleBraces, cleanLLMAnswer, formatTemplate, extractUsedConstructs } = require("./agentUtils.js")
const { agentState, LLMType } = require("./agentState.js")
const { normalizeInvocationUsage, aggregateInvocationUsages } = require("../utils/usageTracker.js")
const { logger } = require("../utils/logger")
const vscode = require('vscode');
const { z } = require('zod')

function extractStructuredPayloadAndUsage(invokeResult, httpUsages, startHttpIdx) {
    let parsedPayload = invokeResult;
    let lcUsage = null;

    if (
        invokeResult
        && typeof invokeResult === "object"
        && ("parsed" in invokeResult || "raw" in invokeResult)
        && !Array.isArray(invokeResult.results)
    ) {
        lcUsage = invokeResult.raw?.usage_metadata ?? invokeResult.raw?.response_metadata?.tokenUsage ?? null;
        if (invokeResult.parsingError) {
            throw invokeResult.parsingError;
        }
        // With includeRaw, LangChain reports a failed parse as parsed: null instead of throwing
        if (invokeResult.parsed === null || invokeResult.parsed === undefined) {
            throw new Error("The model returned a response that does not match the expected explanation format.");
        }
        parsedPayload = invokeResult.parsed;
    } else if (invokeResult && typeof invokeResult === "object" && invokeResult.usage_metadata) {
        lcUsage = invokeResult.usage_metadata;
    }

    const capturedSlice = httpUsages.slice(startHttpIdx);
    let normalized;
    if (capturedSlice.length > 0) {
        const perHttp = capturedSlice.map(raw => normalizeInvocationUsage(raw, null));
        const agg = aggregateInvocationUsages(perHttp, capturedSlice.length);
        normalized = {
            inputTokens: agg.inputTokens,
            outputTokens: agg.outputTokens,
            cachedInputTokens: agg.cachedInputTokens,
            tokensComplete: agg.tokensComplete
        };
    } else {
        const single = normalizeInvocationUsage(null, lcUsage);
        normalized = {
            inputTokens: single.inputTokens,
            outputTokens: single.outputTokens,
            cachedInputTokens: single.cachedInputTokens,
            tokensComplete: single.inputTokens !== null && single.outputTokens !== null
        };
    }

    return { parsedPayload, usage: normalized };
}

async function planner(state) {
    const schema = z.object({
        results: z.array(
            z.object({
                text: z.string().describe("Code snippet exactly as has been sent from the user (no change in indentation or spaces)"),
                description: z.string().describe("A natural language description of what the code does written in a way that follows the user preferences.  Write the string \"No exp\" as description if the code is trivial and explanations are useless (e.g. simple assign statement, simple declarations, basic return statements)")
            })
        ).describe("A list of code snippets with their descriptions")
    }).describe("An object containing a list of results");

    const httpUsages = [];
    const collector = Array.isArray(state["usageCollector"]) ? state["usageCollector"] : null;
    const onHttpUsage = collector
        ? (rawUsage) => {
            httpUsages.push(rawUsage);
        }
        : null;

    const client = await runWithHttpUsageTap(onHttpUsage, async () => (
        state["endpointUrl"]
            ? LLMFactory.createLLM(
                state["llmType"],
                state["modelName"],
                state["llmAPI"],
                { endpointUrl: state["endpointUrl"] }
            )
            : LLMFactory.createLLM(
                state["llmType"],
                state["modelName"],
                state["llmAPI"]
            )
    ));
    const isLocal = state["llmType"] === LLMType.LOCAL;
    const useIncludeRaw = Boolean(collector);
    const llm = isLocal
        ? (useIncludeRaw ? client.withStructuredOutput(schema, { includeRaw: true }) : client.withStructuredOutput(schema))
        : client.withStructuredOutput(schema, useIncludeRaw ? { strict: true, includeRaw: true } : { strict: true });

    // from all the imports, extract only the ones actually used in the code we are analyzing
    const importedConstructsCode = extractUsedConstructs(state["inputCode"], state["importedConstructs"])
    logger.warn("agent", state["inputCode"])
    // CASO BASE: PRIMA RUN
    if (state["syntaxCheckMessage"] === undefined) {
        let userInput = `
            ## User mental state: 
            ${state["userProfile"]}

            ## Imported Code: 
            ${doubleBraces(importedConstructsCode)}

            ## Source code That you will describe: 
            ${doubleBraces(state["inputCode"])}`;

        console.log(`DOCUMENTAZIONE = ${state["documentationContext"]}`)
        if (state["documentationContext"]) {
            userInput += `
            ## Documentation Context: 
            ${doubleBraces(state["documentationContext"])}`;
        }

        var prompt = ChatPromptTemplate.fromMessages([
            [
                "system",
                PLANNING_SYSTEM_PROMPT
            ],
            [
                "user",
                userInput
            ],
        ]);

        state["currentAttemptNumber"] = 0;
    }

    // CASO IN CUI ABBIAMO UNA CRITICA
    else if (state["critique"] !== "OK") {
        logger.warn("agent", "critique found.")
        logger.warn("agent", `${state["critique"]}`)
        var prompt = ChatPromptTemplate.fromMessages([
            [
                "system",
                PLANNING_SYSTEM_PROMPT
            ],
            [
                "user",
                doubleBraces("DO NOT ADD ```json in the response. This is the source code: " + state["inputCode"] + " This is your older answer: " + state["outputString"] + " this is my critique for you: " + state["critique"])
            ],
        ]);

        state["currentAttemptNumber"] = state["currentAttemptNumber"] + 1;
    }

    let response;
    const invocationUsages = [];
    const recordAttemptUsage = (usageObj) => {
        invocationUsages.push(usageObj);
        if (collector) {
            collector.push(usageObj);
        }
    };

    const primaryHttpStart = httpUsages.length;
    try {
        const chain = prompt.pipe(llm);
        const rawInvokeResult = await chain.invoke();
        const extracted = extractStructuredPayloadAndUsage(rawInvokeResult, httpUsages, primaryHttpStart);
        response = extracted.parsedPayload;
        recordAttemptUsage(extracted.usage);
    } catch (error) {
        // Capture any HTTP usage reported before schema parsing or SDK error
        if (httpUsages.length > primaryHttpStart) {
            const perHttp = httpUsages.slice(primaryHttpStart).map(raw => normalizeInvocationUsage(raw, null));
            const agg = aggregateInvocationUsages(perHttp, httpUsages.length - primaryHttpStart);
            recordAttemptUsage({
                inputTokens: agg.inputTokens,
                outputTokens: agg.outputTokens,
                cachedInputTokens: agg.cachedInputTokens,
                tokensComplete: agg.tokensComplete
            });
        } else if (isLocal === false && collector) {
            // Invocation attempted and failed without usage metadata
            recordAttemptUsage({
                inputTokens: null,
                outputTokens: null,
                cachedInputTokens: null,
                tokensComplete: false
            });
        }

        if (isLocal) {
            const fallbackHttpStart = httpUsages.length;
            try {
                const rawResponse = await prompt.pipe(client).invoke();
                const extractedFallback = extractStructuredPayloadAndUsage(rawResponse, httpUsages, fallbackHttpStart);
                recordAttemptUsage(extractedFallback.usage);
                const content = typeof rawResponse?.content === "string"
                    ? rawResponse.content
                    : JSON.stringify(rawResponse?.content ?? "");
                const cleaned = cleanLLMAnswer(content).trim();
                const parsedJson = JSON.parse(cleaned);
                const normalized = Array.isArray(parsedJson) ? { results: parsedJson } : parsedJson;
                response = schema.parse(normalized);
            } catch (fallbackError) {
                if (httpUsages.length > fallbackHttpStart && invocationUsages.length === 0) {
                    const perHttp = httpUsages.slice(fallbackHttpStart).map(raw => normalizeInvocationUsage(raw, null));
                    const agg = aggregateInvocationUsages(perHttp, httpUsages.length - fallbackHttpStart);
                    recordAttemptUsage({
                        inputTokens: agg.inputTokens,
                        outputTokens: agg.outputTokens,
                        cachedInputTokens: agg.cachedInputTokens,
                        tokensComplete: agg.tokensComplete
                    });
                } else if (collector && collector.length === 0) {
                    recordAttemptUsage({
                        inputTokens: null,
                        outputTokens: null,
                        cachedInputTokens: null,
                        tokensComplete: false
                    });
                }
                vscode.window.showErrorMessage(`Error during Local Agent execution: ${fallbackError.message || fallbackError}`);
                throw new Error(fallbackError.message || String(fallbackError));
            }
        } else {
            vscode.window.showErrorMessage(`Error during Agent execution: ${error} `);
            throw new Error(error.message);
        }
    }

    const plannerUsageSummary = aggregateInvocationUsages(invocationUsages, invocationUsages.length || 1);

    let responseString = response
    const list = response.results ?? [];

    const jsonList = list.map(item => ({
        text: (item.text ?? "").trimStart(),
        description: item.description ?? ""
    }));

    // Convertila in una stringa JSON formattata
    const newResponseString = JSON.stringify(jsonList, null, 2);

    console.log(newResponseString);
    // responseString = cleanLLMAnswer(responseString)

    if (!responseString) {
        return {
            inputCode: state["inputCode"],
            usageMetadata: plannerUsageSummary
        };
    }
    return {
        inputCode: state["inputCode"],
        outputString: newResponseString,
        currentAttemptNumber: state["currentAttemptNumber"],
        usageMetadata: plannerUsageSummary
    };
}

// voglio vedere se ciò che LLM ha generato è un JSON
async function syntaxCheckNode(state) {
    let parsed;

    try {
        parsed = JSON.parse(state["outputString"]);

        if (Array.isArray(parsed)) {
            parsed.forEach((item, index) => {
                if (typeof item["text"] === "string") {
                    parsed[index]["text"] = item["text"].trimStart();
                }
            });
        } else {
            logger.warn("agent", "Expected a list of JSON objects, got a single object.");
            if (typeof parsed["text"] === "string") {
                parsed["text"] = parsed["text"].trimStart();
            }
        }
    } catch (err) {
        logger.error("agent", `JSON was not correct - error: ${err}`);
        return {
            syntaxCheckMessage: `The following string does not represent a correct JSON, please correct it. ${state["outputString"]}`
        };
    }

    return {
        syntaxCheckMessage: "OK",
        outputStructure: parsed
    };
}

async function critiqueNode(state) {
    let llm = await LLMFactory.createLLM(state["llmType"], state["modelName"], state["llmAPI"]);

    const prompt = ChatPromptTemplate.fromMessages([
        [
            "system",
            CRITIQUE_SYSTEM_PROMPT
        ],
        [
            "user",
            doubleBraces("Respond only with OK or NOT OK. This is the structure: \n" + doubleBraces(JSON.stringify(state["outputStructure"])))
        ],
    ]);

    const chain = prompt.pipe(llm);
    let response = await chain.invoke();
    let critiqueResponseString = response["content"]
    critiqueResponseString = cleanLLMAnswer(critiqueResponseString)
    console.log("critique response = ", critiqueResponseString)

    if (!critiqueResponseString) {
        return { inputCode: state["inputCode"] };
    }

    return { critique: critiqueResponseString };
}

async function isCritiqueOK(state) {
    if (state["critique"] === "OK" || state["critique"] === "\nOK") {
        return END;
    }
    else
        if (state["currentAttemptNumber"] > state["maxAttempts"]) {
            return END
        }
    return "plannerNode"
}

async function isSyntaxOK(state) {
    if (state["syntaxCheckMessage"] === "OK") {
        //return "critiqueNode";
        return END;
    }
    else
        if (state["currentAttemptNumber"] > state["maxAttempts"]) {
            vscode.window.showInformationMessage(`Can not provide explanations for ${state["inputCode"].slice(0, 30)}`)
            return END
        }

    return "plannerNode"
}

const agent = new StateGraph(agentState)
    .addNode("plannerNode", planner)
    .addNode("syntaxCheck", syntaxCheckNode)
    //.addNode("critiqueNode", critiqueNode)
    .addEdge(START, "plannerNode")
    .addEdge("plannerNode", "syntaxCheck")
//.addConditionalEdges("syntaxCheck", isSyntaxOK)
//.addConditionalEdges("critiqueNode", isCritiqueOK);

module.exports = { agent };
