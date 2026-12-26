const assert = require("node:assert/strict");
const Module = require("node:module");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const { ChatOpenAI } = require("@langchain/openai");

test("CR3 - Local Usage Statistics Dashboard, Token Capture, Cost Estimation & Regression", async (t) => {
    const codeSnippetA = "function sum(a, b) { return a + b; }";
    const codeSnippetB = "function mul(a, b) { return a * b; }";
    const fullDocCode = `${codeSnippetA}\n${codeSnippetB}`;

    const infoMessages = [];
    const errorMessages = [];
    const warningMessages = [];
    const decorations = [];
    const webviewPanels = [];
    const registeredCommands = new Map();
    const explanationCache = new Map();

    let activeTextEditor = null;
    let constructsToReturn = [];
    let fetchHandler = null;

    class Position {
        constructor(line, character) {
            Object.assign(this, { line, character });
        }
    }

    class Range {
        constructor(startLineOrPos, startCharOrEndPos, endLine, endChar) {
            if (typeof startLineOrPos === "number") {
                this.start = new Position(startLineOrPos, startCharOrEndPos);
                this.end = new Position(endLine, endChar);
            } else {
                this.start = startLineOrPos;
                this.end = startCharOrEndPos;
            }
        }
    }

    const createMultiConstructEditor = ({ withSelection = false } = {}) => {
        const lines = fullDocCode.split("\n");
        return {
            selection: withSelection
                ? { isEmpty: false, start: new Position(0, 0), end: new Position(0, codeSnippetA.length) }
                : { isEmpty: true },
            document: {
                lineCount: lines.length,
                getText: (range) => {
                    if (!range) return fullDocCode;
                    if (range.start?.line === 0 && range.end?.line === 0) return codeSnippetA;
                    if (range.start?.line === 1 && range.end?.line === 1) return codeSnippetB;
                    return fullDocCode;
                },
                positionAt: (offset) => {
                    if (offset <= codeSnippetA.length) {
                        return new Position(0, offset);
                    }
                    return new Position(1, offset - codeSnippetA.length - 1);
                },
                lineAt: (lineIdx) => ({ text: lines[lineIdx] || "" })
            },
            setDecorations: (type, ranges) => decorations.push({ type, ranges })
        };
    };

    const vscode = {
        Position,
        Range,
        ViewColumn: { One: 1, Beside: 2 },
        ColorThemeKind: { Dark: 2, HighContrast: 3 },
        commands: {
            registerCommand: (name, callback) => {
                registeredCommands.set(name, callback);
                return { dispose: () => {} };
            }
        },
        window: {
            get activeTextEditor() {
                return activeTextEditor;
            },
            activeColorTheme: { kind: 1 },
            createTextEditorDecorationType: (options) => ({ ...options, dispose: () => {} }),
            showInformationMessage: (msg) => {
                infoMessages.push(msg);
                return Promise.resolve(undefined);
            },
            showErrorMessage: (msg) => {
                errorMessages.push(msg);
                return Promise.resolve(undefined);
            },
            showWarningMessage: (msg) => {
                warningMessages.push(msg);
                return Promise.resolve(undefined);
            },
            createWebviewPanel: (viewType, title) => {
                let messageHandler = null;
                let disposeHandler = null;
                const panel = {
                    viewType,
                    title,
                    revealed: 0,
                    webview: {
                        html: "",
                        postMessage: () => {},
                        onDidReceiveMessage: (handler) => {
                            messageHandler = handler;
                        }
                    },
                    reveal: () => {
                        panel.revealed += 1;
                    },
                    onDidDispose: (handler) => {
                        disposeHandler = handler;
                    },
                    triggerMessage: async (msg) => {
                        if (messageHandler) await messageHandler(msg);
                    },
                    dispose: () => {
                        if (disposeHandler) disposeHandler();
                    }
                };
                webviewPanels.push(panel);
                return panel;
            }
        }
    };

    // Real ChatOpenAI with mocked global fetch so we test actual HTTP response parsing + structured output + usage tap
    class FetchBackedChatOpenAI extends ChatOpenAI {
        constructor(options) {
            super({
                ...options,
                maxRetries: 0
            });
        }
    }

    const origLoad = Module._load;
    t.mock.method(Module, "_load", function (request, parent, isMain) {
        if (request === "vscode") return vscode;
        if (request.toLowerCase() === "@langchain/openai") {
            return { ChatOpenAI: FetchBackedChatOpenAI };
        }
        if (parent?.filename.endsWith("/commands/explainCodeCommand.js")) {
            if (request === "../utils/constructsRetriever") {
                return {
                    findConstructs: async () => constructsToReturn,
                    extractImportedConstructs: async () => ({})
                };
            }
            if (request === "../vectorDB/vectorRetriever") {
                return { retrieve: async () => [] };
            }
            if (request === "../utils/cache.js") {
                return {
                    getCachedExplanation: (key) => explanationCache.get(key),
                    storeExplanation: (key, val) => explanationCache.set(key, val)
                };
            }
        }
        return origLoad.call(this, request, parent, isMain);
    });

    t.mock.method(globalThis, "fetch", async (url, init) => {
        if (!fetchHandler) {
            throw new Error(`Unexpected fetch to ${url}`);
        }
        return fetchHandler(url, init);
    });

    const {
        resolveModelTariff,
        estimateRequestCost
    } = require("../../src/utils/pricing");
    const {
        USAGE_STORAGE_KEY,
        MAX_STORED_REQUESTS,
        ALLOWED_RECORD_KEYS,
        normalizeInvocationUsage,
        aggregateInvocationUsages,
        buildUsageRecord,
        getUsageHistory,
        createRequestTracker,
        recordUsageRequest,
        clearUsageHistory,
        summarizeUsageHistory
    } = require("../../src/utils/usageTracker");
    const {
        showUsageDashboardCommand,
        renderUsageDashboardHtml,
        resetActiveDashboardPanelForTests
    } = require("../../src/commands/usageDashboardCommand");
    const { explainCodeCommand } = require("../../src/commands/explainCodeCommand");
    const { decoratedIndexes } = require("../../src/utils/extensionUtils");
    const { activate } = require("../../extension");

    const createContext = (initial = {}, persistentMap = null) => {
        const store = persistentMap || new Map(Object.entries(initial));
        return {
            store,
            subscriptions: [],
            globalState: {
                get: (key) => store.get(key),
                update: async (key, val) => {
                    if (val === undefined) store.delete(key);
                    else store.set(key, JSON.parse(JSON.stringify(val)));
                }
            }
        };
    };

    const resetEnv = () => {
        infoMessages.length = 0;
        errorMessages.length = 0;
        warningMessages.length = 0;
        decorations.length = 0;
        decoratedIndexes.length = 0;
        webviewPanels.length = 0;
        registeredCommands.clear();
        explanationCache.clear();
        activeTextEditor = null;
        constructsToReturn = [];
        fetchHandler = null;
        resetActiveDashboardPanelForTests();
    };

    const buildOpenAIJsonResponse = (resultsObj, usageObj) => {
        const payload = {
            id: "chatcmpl-cr3-test",
            object: "chat.completion",
            created: 1733500000,
            model: "gpt-4o",
            choices: [
                {
                    index: 0,
                    message: {
                        role: "assistant",
                        content: typeof resultsObj === "string" ? resultsObj : JSON.stringify(resultsObj)
                    },
                    finish_reason: "stop"
                }
            ]
        };
        if (usageObj !== undefined) {
            payload.usage = usageObj;
        }
        return new Response(JSON.stringify(payload), {
            status: 200,
            headers: { "content-type": "application/json" }
        });
    };

    await t.test("manifest and extension registration expose TARS: Show Usage Dashboard", () => {
        resetEnv();
        const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "../../package.json"), "utf-8"));
        const declared = pkg.contributes.commands;
        const dashEntry = declared.find(c => c.command === "tars.show-usage-dashboard");
        assert.ok(dashEntry, "package.json must declare tars.show-usage-dashboard");
        assert.equal(dashEntry.title, "TARS: Show Usage Dashboard");

        const ctx = createContext();
        activate(ctx);
        for (const cmd of declared) {
            assert.ok(registeredCommands.has(cmd.command), `Command ${cmd.command} must be registered in activate()`);
        }
    });

    await t.test("pricing calculations support input, cached input, output, missing data, unknown tariffs and local models", () => {
        // Known paid tariff with provider-cached input tokens (subtracted from base input to prevent double charging)
        // gpt-4o: $2.50/1M input, $1.25/1M cached input, $10.00/1M output
        // 1,000,000 input (of which 400,000 cached => 600,000 uncached) + 200,000 output
        // Cost = 0.6 * 2.50 ($1.50) + 0.4 * 1.25 ($0.50) + 0.2 * 10.00 ($2.00) = $4.00
        const costWithCache = estimateRequestCost({
            provider: "openai",
            modelName: "gpt-4o",
            llmCalls: 1,
            inputTokens: 1_000_000,
            outputTokens: 200_000,
            cachedInputTokens: 400_000,
            tokensComplete: true
        });
        assert.equal(costWithCache.status, "available");
        assert.equal(costWithCache.partial, false);
        assert.equal(costWithCache.estimatedUsd, 4.0);
        assert.equal(costWithCache.tariff.tariffId, "openai:gpt-4o");

        // Versioned snapshot resolves to base tariff
        assert.equal(resolveModelTariff("openai", "gpt-4o-2024-11-20")?.tariffId, "openai:gpt-4o");
        assert.equal(resolveModelTariff("openai", "gpt-4.1-mini-2025-04-14")?.tariffId, "openai:gpt-4.1-mini");

        // Explicit zero tokens -> $0.00 available (distinct from missing)
        const zeroCost = estimateRequestCost({
            provider: "openai",
            modelName: "gpt-4.1",
            llmCalls: 1,
            inputTokens: 0,
            outputTokens: 0,
            tokensComplete: true
        });
        assert.equal(zeroCost.status, "available");
        assert.equal(zeroCost.estimatedUsd, 0);

        // Explanation cache hit (0 LLM calls) -> $0.00 available
        const cacheHitCost = estimateRequestCost({
            provider: "openai",
            modelName: "gpt-4o",
            llmCalls: 0,
            inputTokens: 0,
            outputTokens: 0
        });
        assert.equal(cacheHitCost.status, "available");
        assert.equal(cacheHitCost.estimatedUsd, 0);

        // Missing output tokens -> unavailable (total tokens alone cannot reconstruct input/output cost)
        const missingTokensCost = estimateRequestCost({
            provider: "openai",
            modelName: "gpt-4o",
            llmCalls: 1,
            inputTokens: 500,
            outputTokens: null
        });
        assert.equal(missingTokensCost.status, "unavailable");
        assert.equal(missingTokensCost.estimatedUsd, null);

        // Unknown paid model tariff -> unavailable
        const unknownTariffCost = estimateRequestCost({
            provider: "openai",
            modelName: "gpt-future-unknown",
            llmCalls: 1,
            inputTokens: 500,
            outputTokens: 200
        });
        assert.equal(unknownTariffCost.status, "unavailable");
        assert.equal(unknownTariffCost.estimatedUsd, null);

        // Local model (even if named gpt-4o) -> not_applicable
        const localCost = estimateRequestCost({
            provider: "local",
            modelName: "gpt-4o",
            llmCalls: 1,
            inputTokens: 500,
            outputTokens: 200
        });
        assert.equal(localCost.status, "not_applicable");
        assert.equal(localCost.estimatedUsd, null);
    });

    await t.test("preserves structured output token metadata, explicit 0 tokens, and usage on out-of-schema failures", async () => {
        resetEnv();
        activeTextEditor = createMultiConstructEditor({ withSelection: true });
        const ctx = createContext({
            tarsConfiguration: {
                llmName: "gpt-4o",
                llmType: "openai",
                openaiApiKey: "sk-secret-do-not-store"
            },
            userMind: { "What is your programming experience level?": "Expert" }
        });

        // 1) Normal structured output response with positive tokens + cached_tokens
        fetchHandler = async () => buildOpenAIJsonResponse(
            { results: [{ text: codeSnippetA, description: "Adds a and b." }] },
            { prompt_tokens: 200, completion_tokens: 50, total_tokens: 250, prompt_tokens_details: { cached_tokens: 40 } }
        );

        const ok1 = await explainCodeCommand(ctx);
        assert.equal(ok1, true);
        assert.equal(decorations.length, 1);

        let history = getUsageHistory(ctx);
        assert.equal(history.length, 1);
        assert.equal(history[0].status, "completed");
        assert.equal(history[0].llmCalls, 1);
        assert.equal(history[0].cachedFragments, 0);
        assert.equal(history[0].inputTokens, 200);
        assert.equal(history[0].outputTokens, 50);
        assert.equal(history[0].cachedInputTokens, 40);
        // Cost: (160 * 2.5 + 40 * 1.25 + 50 * 10) / 1e6 = (400 + 50 + 500) / 1e6 = 0.00095
        assert.equal(history[0].estimatedCostUsd, 0.00095);

        // 2) Explicit 0 tokens preserved as 0 (not null) via HTTP usage tap even though LangChain drops 0s
        explanationCache.clear();
        decoratedIndexes.length = 0;
        fetchHandler = async () => buildOpenAIJsonResponse(
            { results: [{ text: codeSnippetA, description: "Adds a and b." }] },
            { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }
        );
        const ok2 = await explainCodeCommand(ctx);
        assert.equal(ok2, true);
        history = getUsageHistory(ctx);
        assert.equal(history[0].inputTokens, 0);
        assert.equal(history[0].outputTokens, 0);
        assert.equal(history[0].estimatedCostUsd, 0);
        assert.equal(history[0].costStatus, "available");

        // 3) Out-of-schema / invalid JSON response still records failed request AND preserves HTTP usage tokens
        explanationCache.clear();
        fetchHandler = async () => buildOpenAIJsonResponse(
            "NOT_VALID_JSON_AT_ALL",
            { prompt_tokens: 140, completion_tokens: 15, total_tokens: 155 }
        );
        const ok3 = await explainCodeCommand(ctx);
        assert.equal(ok3, false);
        history = getUsageHistory(ctx);
        assert.equal(history[0].status, "failed");
        assert.equal(history[0].llmCalls, 1);
        assert.equal(history[0].inputTokens, 140);
        assert.equal(history[0].outputTokens, 15);
        assert.ok(history[0].estimatedCostUsd > 0);
    });

    await t.test("reports a clear error and keeps usage when a tool-calling model returns an invalid structured response", async () => {
        // gpt-4-turbo / gpt-3.5-turbo use tool calling: with includeRaw LangChain yields parsed: null instead of throwing
        for (const modelName of ["gpt-4-turbo", "gpt-3.5-turbo"]) {
            for (const invalidArguments of ['{"foo":1}', '{"results":[{"te']) {
                resetEnv();
                activeTextEditor = createMultiConstructEditor({ withSelection: true });
                const ctx = createContext({
                    tarsConfiguration: { llmName: modelName, llmType: "openai", openaiApiKey: "sk-test-123" },
                    userMind: { "What is your programming experience level?": "Expert" }
                });
                fetchHandler = async () => new Response(JSON.stringify({
                    id: "chatcmpl-cr3-tool",
                    object: "chat.completion",
                    created: 1733500000,
                    model: modelName,
                    choices: [{
                        index: 0,
                        finish_reason: "tool_calls",
                        message: {
                            role: "assistant",
                            content: null,
                            tool_calls: [{
                                id: "call_1",
                                type: "function",
                                function: { name: "extract", arguments: invalidArguments }
                            }]
                        }
                    }],
                    usage: { prompt_tokens: 140, completion_tokens: 15, total_tokens: 155 }
                }), { status: 200, headers: { "content-type": "application/json" } });

                assert.equal(await explainCodeCommand(ctx), false);
                assert.ok(errorMessages.some(msg => /does not match the expected explanation format/.test(msg)), errorMessages.join(" | "));
                assert.ok(!errorMessages.some(msg => /Cannot read properties/.test(msg)));

                const [record] = getUsageHistory(ctx);
                assert.equal(record.status, "failed");
                assert.equal(record.llmCalls, 1);
                assert.equal(record.inputTokens, 140);
                assert.equal(record.outputTokens, 15);
            }
        }
    });

    await t.test("distinguishes requests from fragments, tracks cache hits with 0 LLM calls, and classifies completed / partial / failed", async () => {
        resetEnv();

        // No active editor -> does NOT record a request
        const ctx = createContext({
            tarsConfiguration: { llmName: "gpt-4o", llmType: "openai", openaiApiKey: "sk-test-123" },
            userMind: {}
        });
        activeTextEditor = null;
        assert.equal(await explainCodeCommand(ctx), false);
        assert.equal(getUsageHistory(ctx).length, 0);

        // Active editor with 2 constructs (1 Explain Code launch = 1 request with 2 fragments)
        activeTextEditor = createMultiConstructEditor({ withSelection: false });
        constructsToReturn = [
            { name: "sum", type: "Function", sourceCode: codeSnippetA, range: new Range(0, 0, 0, codeSnippetA.length) },
            { name: "mul", type: "Function", sourceCode: codeSnippetB, range: new Range(1, 0, 1, codeSnippetB.length) }
        ];

        // Run A: Both fragments hit LLM and succeed -> 1 request, completed, 2 fragments, 0 cached, 2 LLM calls
        let callIdx = 0;
        fetchHandler = async () => {
            callIdx += 1;
            const snippet = callIdx === 1 ? codeSnippetA : codeSnippetB;
            return buildOpenAIJsonResponse(
                { results: [{ text: snippet, description: `Explains fragment ${callIdx}` }] },
                { prompt_tokens: 100, completion_tokens: 30, total_tokens: 130 }
            );
        };
        assert.equal(await explainCodeCommand(ctx), true);
        let history = getUsageHistory(ctx);
        assert.equal(history.length, 1);
        assert.equal(history[0].status, "completed");
        assert.equal(history[0].fragmentsTotal, 2);
        assert.equal(history[0].fragmentsExplained, 2);
        assert.equal(history[0].cachedFragments, 0);
        assert.equal(history[0].llmCalls, 2);
        assert.equal(history[0].inputTokens, 200);
        assert.equal(history[0].outputTokens, 60);

        // Run B: Repeat same request -> 100% served from explanation cache -> 0 new LLM calls, 0 new tokens, $0 cost
        fetchHandler = async () => {
            throw new Error("Should not call network when fragments are in explanation cache");
        };
        decoratedIndexes.length = 0;
        assert.equal(await explainCodeCommand(ctx), true);
        history = getUsageHistory(ctx);
        assert.equal(history.length, 2);
        assert.equal(history[0].status, "completed");
        assert.equal(history[0].cachedFragments, 2);
        assert.equal(history[0].llmCalls, 0);
        assert.equal(history[0].inputTokens, 0);
        assert.equal(history[0].outputTokens, 0);
        assert.equal(history[0].estimatedCostUsd, 0);

        // Run C: Mixed request (fragment 1 from cache, fragment 2 uncached and fails) -> status: "partial"
        // Clear only fragment 2 by changing fragment 2 code
        const codeSnippetC = "function sub(a, b) { return a - b; }";
        constructsToReturn = [
            { name: "sum", type: "Function", sourceCode: codeSnippetA, range: new Range(0, 0, 0, codeSnippetA.length) },
            { name: "sub", type: "Function", sourceCode: codeSnippetC, range: new Range(1, 0, 1, codeSnippetB.length) }
        ];
        fetchHandler = async () => {
            throw new Error("Network timeout on second fragment");
        };
        decoratedIndexes.length = 0;
        assert.equal(await explainCodeCommand(ctx), false);
        history = getUsageHistory(ctx);
        assert.equal(history.length, 3);
        assert.equal(history[0].status, "partial");
        assert.equal(history[0].fragmentsTotal, 2);
        assert.equal(history[0].fragmentsExplained, 1);
        assert.equal(history[0].cachedFragments, 1);
        assert.equal(history[0].llmCalls, 1);
        assert.equal(history[0].inputTokens, null);
        assert.equal(history[0].outputTokens, null);

        // Run D: Pre-loop failure (e.g. missing userMind profile) with active editor -> recorded as "failed"
        const noProfileCtx = createContext({
            tarsConfiguration: { llmName: "gpt-4o", llmType: "openai", openaiApiKey: "sk-test-123" }
        });
        assert.equal(await explainCodeCommand(noProfileCtx), false);
        const noProfileHistory = getUsageHistory(noProfileCtx);
        assert.equal(noProfileHistory.length, 1);
        assert.equal(noProfileHistory[0].status, "failed");
        assert.equal(noProfileHistory[0].llmCalls, 0);
    });

    await t.test("never stores source code, explanations, prompts, or credentials in usage records", async () => {
        resetEnv();
        const secretKey = "sk-SUPER-SECRET-CREDENTIAL-999";
        const secretCode = "const SECRET_SOURCE_IDENTIFIER = 1337;";
        const secretExplanation = "UNIQUE_EXPLANATION_TEXT_DO_NOT_PERSIST";
        const secretPromptTrait = "UNIQUE_USER_MIND_PROMPT_TRAIT";

        activeTextEditor = {
            selection: { isEmpty: false },
            document: {
                lineCount: 1,
                getText: () => secretCode,
                positionAt: (offset) => new Position(0, offset),
                lineAt: () => ({ text: secretCode })
            },
            setDecorations: () => {}
        };

        const ctx = createContext({
            tarsConfiguration: {
                llmName: "gpt-4o",
                llmType: "openai",
                openaiApiKey: secretKey
            },
            userMind: {
                "What is your programming experience level?": secretPromptTrait
            }
        });

        fetchHandler = async () => buildOpenAIJsonResponse(
            { results: [{ text: secretCode, description: secretExplanation }] },
            { prompt_tokens: 80, completion_tokens: 25, total_tokens: 105 }
        );

        assert.equal(await explainCodeCommand(ctx), true);

        // Also test direct record injection with forbidden extra fields
        await recordUsageRequest(ctx, {
            status: "completed",
            provider: "openai",
            modelName: "gpt-4o",
            durationMs: 120,
            sourceCode: secretCode,
            explanation: secretExplanation,
            prompt: secretPromptTrait,
            apiKey: secretKey
        });

        const rawPersisted = JSON.stringify(ctx.globalState.get(USAGE_STORAGE_KEY));
        assert.ok(!rawPersisted.includes(secretKey), "Must never store API credentials");
        assert.ok(!rawPersisted.includes(secretCode), "Must never store user source code");
        assert.ok(!rawPersisted.includes(secretExplanation), "Must never store generated explanations");
        assert.ok(!rawPersisted.includes(secretPromptTrait), "Must never store user prompts / ToM answers");

        for (const entry of ctx.globalState.get(USAGE_STORAGE_KEY)) {
            for (const key of Object.keys(entry)) {
                assert.ok(ALLOWED_RECORD_KEYS.includes(key), `Unexpected field in persisted record: ${key}`);
            }
        }
    });

    await t.test("enforces 50-request cap, persists across extension restart, handles rapid concurrent updates and clear without resurrecting cleared history", async () => {
        resetEnv();
        const sharedDiskBacking = new Map();
        const session1Context = createContext({}, sharedDiskBacking);

        // Fire 55 concurrent writes rapidly
        const writes = [];
        for (let i = 1; i <= 55; i += 1) {
            writes.push(recordUsageRequest(session1Context, {
                id: `req-${i}`,
                status: i % 5 === 0 ? "failed" : "completed",
                provider: "openai",
                modelName: "gpt-4o",
                durationMs: i * 10,
                fragmentsTotal: 1,
                fragmentsExplained: i % 5 === 0 ? 0 : 1,
                cachedFragments: 0,
                llmCalls: 1,
                inputTokens: 100 + i,
                outputTokens: 20 + i
            }));
        }
        await Promise.all(writes);

        const after55 = getUsageHistory(session1Context);
        assert.equal(after55.length, MAX_STORED_REQUESTS);
        assert.equal(after55.length, 50);
        // Most recent 50 (req-55 down to req-6) are retained, oldest 5 evicted
        assert.equal(after55[0].id, "req-55");
        assert.equal(after55[49].id, "req-6");

        // Simulate VS Code / extension restart with a brand new ExtensionContext backed by the same persisted globalState
        const session2Context = createContext({}, sharedDiskBacking);
        const restoredAfterRestart = getUsageHistory(session2Context);
        assert.equal(restoredAfterRestart.length, 50);
        assert.equal(restoredAfterRestart[0].id, "req-55");
        assert.equal(restoredAfterRestart[0].inputTokens, 155);
        assert.ok(restoredAfterRestart[0].estimatedCostUsd > 0);

        // In-flight request started BEFORE clearUsageHistory must not re-populate cleared dashboard
        const inFlightTracker = createRequestTracker(session2Context);
        await clearUsageHistory(session2Context);
        assert.equal(getUsageHistory(session2Context).length, 0);

        const staleResult = await recordUsageRequest(session2Context, {
            id: "stale-in-flight",
            status: "completed",
            provider: "openai",
            modelName: "gpt-4o",
            durationMs: 500,
            llmCalls: 1,
            inputTokens: 100,
            outputTokens: 50
        }, inFlightTracker);
        assert.equal(staleResult, null);
        assert.equal(getUsageHistory(session2Context).length, 0);

        // New request started AFTER clearUsageHistory is recorded normally
        const freshTracker = createRequestTracker(session2Context);
        await recordUsageRequest(session2Context, {
            id: "fresh-after-clear",
            status: "completed",
            provider: "local",
            modelName: "qwen2.5-coder:3b",
            durationMs: 300,
            llmCalls: 1,
            inputTokens: 90,
            outputTokens: 40
        }, freshTracker);
        assert.equal(getUsageHistory(session2Context).length, 1);
        assert.equal(getUsageHistory(session2Context)[0].id, "fresh-after-clear");
    });

    await t.test("dashboard summarizes average completed duration, partial totals, tariffs, charts (known vs 0 vs missing) and resets via webview message", async () => {
        resetEnv();
        const ctx = createContext();
        activate(ctx);

        // Populate 4 diverse requests:
        // 1. Completed OpenAI gpt-4o with known tokens (duration 1000 ms)
        await recordUsageRequest(ctx, {
            id: "r1",
            status: "completed",
            provider: "openai",
            modelName: "gpt-4o",
            durationMs: 1000,
            fragmentsTotal: 2,
            fragmentsExplained: 2,
            cachedFragments: 1,
            llmCalls: 1,
            inputTokens: 1000,
            outputTokens: 500,
            tokensComplete: true
        });
        // 2. Completed Local model with explicit 0 tokens (duration 3000 ms)
        await recordUsageRequest(ctx, {
            id: "r2",
            status: "completed",
            provider: "local",
            modelName: "qwen2.5-coder:3b",
            durationMs: 3000,
            fragmentsTotal: 1,
            fragmentsExplained: 1,
            cachedFragments: 0,
            llmCalls: 1,
            inputTokens: 0,
            outputTokens: 0,
            tokensComplete: true
        });
        // 3. Partially completed OpenAI request with missing token counts (duration 9000 ms -> excluded from avg completed duration!)
        await recordUsageRequest(ctx, {
            id: "r3",
            status: "partial",
            provider: "openai",
            modelName: "gpt-4o",
            durationMs: 9000,
            fragmentsTotal: 2,
            fragmentsExplained: 1,
            cachedFragments: 0,
            llmCalls: 2,
            inputTokens: null,
            outputTokens: null,
            tokensComplete: false
        });
        // 4. Failed OpenAI request with unknown model tariff (duration 500 ms -> excluded from avg completed duration!)
        await recordUsageRequest(ctx, {
            id: "r4",
            status: "failed",
            provider: "openai",
            modelName: "custom-paid-unknown",
            durationMs: 500,
            fragmentsTotal: 1,
            fragmentsExplained: 0,
            cachedFragments: 0,
            llmCalls: 1,
            inputTokens: 200,
            outputTokens: 40,
            tokensComplete: true
        });

        const records = getUsageHistory(ctx);
        const summary = summarizeUsageHistory(records);

        // Average duration uses ONLY completed requests: (1000 + 3000) / 2 = 2000 ms
        assert.equal(summary.completedCount, 2);
        assert.equal(summary.partialCount, 1);
        assert.equal(summary.failedCount, 1);
        assert.equal(summary.averageCompletedDurationMs, 2000);

        // Partial totals because r3 is missing tokens and r3+r4 lack estimable cost
        assert.equal(summary.inputTokens.total, 1200);
        assert.equal(summary.inputTokens.partial, true);
        assert.equal(summary.outputTokens.total, 540);
        assert.equal(summary.outputTokens.partial, true);
        assert.equal(summary.cost.status, "partial");
        assert.equal(summary.cost.partial, true);
        assert.equal(summary.cost.pricedRequestsCount, 1);
        assert.equal(summary.cost.paidRequestsCount, 3);
        assert.equal(summary.cost.tariffsUsed.length, 1);
        assert.equal(summary.cost.tariffsUsed[0].tariffId, "openai:gpt-4o");

        // Open dashboard via registered VS Code command
        const openDashboard = registeredCommands.get("tars.show-usage-dashboard");
        const panel = openDashboard();
        assert.equal(panel.title, "TARS Usage Dashboard");

        const html = panel.webview.html;
        // Verifies partial indicators, tariff disclosure, and distinct chart states for known, zero, and missing
        assert.ok(html.includes("(Partial)"), "Dashboard HTML must label incomplete totals as Partial");
        assert.ok(html.includes("openai:gpt-4o"), "Dashboard HTML must disclose applied pricing tariff");
        assert.ok(html.includes('data-token-state="known"'), "Chart must render known token bar");
        assert.ok(html.includes('data-token-state="zero"'), "Chart must render distinct zero-token indicator");
        assert.ok(html.includes('data-token-state="missing"'), "Chart must render distinct missing (N/A) indicator");
        assert.ok(html.includes("Not applicable (Local)"), "Local model cost must be shown as Not applicable");
        assert.ok(html.includes("Unavailable"), "Unpriceable cloud request must be shown as Unavailable");

        // Record another request and re-open dashboard -> refreshes on open
        await recordUsageRequest(ctx, {
            id: "r5",
            status: "completed",
            provider: "local",
            modelName: "llama3.2",
            durationMs: 800,
            fragmentsTotal: 1,
            fragmentsExplained: 1,
            cachedFragments: 1,
            llmCalls: 0,
            inputTokens: 0,
            outputTokens: 0
        });
        openDashboard();
        assert.ok(panel.webview.html.includes("5 / 50"));
        assert.ok(panel.webview.html.includes("llama3.2"));

        // Clear statistics from webview -> wipes storage and updates dashboard immediately
        await panel.triggerMessage({ type: "clearUsageStats" });
        assert.equal(getUsageHistory(ctx).length, 0);
        assert.ok(panel.webview.html.includes("0 / 50"));
        assert.ok(panel.webview.html.includes("No Explain Code requests recorded"));
        assert.ok(infoMessages.includes("TARS usage statistics cleared."));
    });

    await t.test("normalizeInvocationUsage and aggregateInvocationUsages handle edge cases cleanly", () => {
        const u1 = normalizeInvocationUsage({ prompt_tokens: 0, completion_tokens: 0 }, null);
        assert.equal(u1.inputTokens, 0);
        assert.equal(u1.outputTokens, 0);

        const u2 = normalizeInvocationUsage({ total_tokens: 99 }, null);
        assert.equal(u2.inputTokens, null);
        assert.equal(u2.outputTokens, null);
        assert.equal(u2.totalTokens, 99);

        const aggMixed = aggregateInvocationUsages([
            { inputTokens: 100, outputTokens: 40 },
            { inputTokens: null, outputTokens: null }
        ], 2);
        assert.equal(aggMixed.inputTokens, 100);
        assert.equal(aggMixed.outputTokens, 40);
        assert.equal(aggMixed.tokensComplete, false);

        const built = buildUsageRecord({ status: "invalid-status", provider: "invalid-provider" });
        assert.equal(built.status, "failed");
        assert.equal(built.provider, "unknown");

        const emptyHtml = renderUsageDashboardHtml([]);
        assert.ok(emptyHtml.includes("0 / 50"));
    });
});
