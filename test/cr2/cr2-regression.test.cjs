const assert = require('node:assert/strict');
const Module = require('node:module');
const { test } = require('node:test');
const { RunnableLambda } = require('@langchain/core/runnables');

test('CR2 regression: provider credentials, validation, first launch, and outcome messages', async (t) => {
    const code = 'const total = price * qty;';
    const explanation = { text: code, description: 'Multiplies price by qty.' };

    const infoMessages = [];
    const errorMessages = [];
    const warningCalls = [];
    const decorations = [];
    const webviewPanels = [];
    const registeredCommands = new Map();
    const cache = new Map();

    let nextWarningChoice = undefined;
    let activeTextEditor = null;
    let mockInvokeBehavior = async (schema) => schema.parse({ results: [explanation] });

    class MockChatOpenAI {
        constructor(options) {
            const runnable = RunnableLambda.from(() => mockInvokeBehavior(null));
            runnable.model = options.model;
            runnable.apiKey = options.apiKey;
            runnable.clientConfig = options.configuration;
            runnable.withStructuredOutput = (schema) => RunnableLambda.from(() => mockInvokeBehavior(schema));
            return runnable;
        }
    }

    class Position {
        constructor(line, character) {
            Object.assign(this, { line, character });
        }
    }

    class Range {
        constructor(start, end) {
            Object.assign(this, { start, end });
        }
    }

    const createEditor = () => ({
        selection: { isEmpty: false },
        document: {
            lineCount: 1,
            getText: () => code,
            positionAt: offset => new Position(0, offset),
            lineAt: () => ({ text: code })
        },
        setDecorations: (type, ranges) => decorations.push({ type, ranges })
    });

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
            createTextEditorDecorationType: options => ({ ...options, dispose: () => {} }),
            showInformationMessage: (msg) => {
                infoMessages.push(msg);
                return Promise.resolve(undefined);
            },
            showErrorMessage: (msg) => {
                errorMessages.push(msg);
                return Promise.resolve(undefined);
            },
            showWarningMessage: (msg, ...args) => {
                warningCalls.push({ msg, args });
                return Promise.resolve(nextWarningChoice);
            },
            createWebviewPanel: (viewType, title) => {
                let messageHandler = null;
                const postedMessages = [];
                const panel = {
                    viewType,
                    title,
                    postedMessages,
                    webview: {
                        html: '',
                        postMessage: (msg) => postedMessages.push(msg),
                        onDidReceiveMessage: (handler) => {
                            messageHandler = handler;
                        }
                    },
                    triggerMessage: (msg) => messageHandler(msg)
                };
                webviewPanels.push(panel);
                return panel;
            }
        }
    };

    const load = Module._load;
    t.mock.method(Module, '_load', function (request, parent, isMain) {
        if (request.toLowerCase() === '@langchain/openai') return { ChatOpenAI: MockChatOpenAI };
        if (request === 'vscode') return vscode;
        if (parent?.filename.endsWith('/commands/explainCodeCommand.js')) {
            if (request === '../utils/constructsRetriever') {
                return { findConstructs: async () => [], extractImportedConstructs: async () => ({}) };
            }
            if (request === '../vectorDB/vectorRetriever') return { retrieve: async () => [] };
            if (request === '../utils/cache.js') {
                return {
                    getCachedExplanation: key => cache.get(key),
                    storeExplanation: (key, value) => cache.set(key, value)
                };
            }
        }
        return load.call(this, request, parent, isMain);
    });

    const { LLMFactory } = require('../../src/agent/llmFactory');
    const createLLM = t.mock.method(LLMFactory, 'createLLM');
    const { LLMType } = require('../../src/agent/agentState');
    const {
        configureTars,
        showConfig,
        viewPanel
    } = require('../../src/commands/configureTarsCommand');
    const { explainCodeCommand } = require('../../src/commands/explainCodeCommand');
    const { decoratedIndexes } = require('../../src/utils/extensionUtils');
    const { activate } = require('../../extension');

    const createContext = (initial = {}) => {
        const store = new Map(Object.entries(initial));
        return {
            subscriptions: [],
            globalState: {
                get: key => store.get(key),
                update: async (key, val) => {
                    if (val === undefined) store.delete(key);
                    else store.set(key, val);
                }
            }
        };
    };

    const resetSpies = () => {
        infoMessages.length = 0;
        errorMessages.length = 0;
        warningCalls.length = 0;
        decorations.length = 0;
        decoratedIndexes.length = 0;
        webviewPanels.length = 0;
        cache.clear();
        createLLM.mock.resetCalls();
        nextWarningChoice = undefined;
        mockInvokeBehavior = async (schema) => schema.parse({ results: [explanation] });
    };

    await t.test('separates OpenAI and Local credentials in UI and when switching providers in both directions', async () => {
        resetSpies();
        const context = createContext({
            tarsConfiguration: {
                llmName: 'gpt-4o',
                llmType: 'openai',
                apiKey: 'sk-fake-openai-123'
            }
        });

        const html = viewPanel(context.globalState.get('tarsConfiguration'));
        assert.ok(html.includes('id="openaiApiKey"'));
        assert.ok(html.includes('id="localApiKey"'));
        assert.ok(!html.includes('id="localApiKey" value="sk-fake-openai-123"'));

        // Switch OpenAI -> Local with empty local key
        const panel1 = configureTars(context);
        await panel1.triggerMessage({
            type: 'modelConfig',
            value: {
                answers: [
                    { question: 'Provider', answer: 'local' },
                    { question: 'Endpoint URL', answer: 'http://localhost:11434/v1' },
                    { question: 'LLM', answer: 'qwen2.5-coder:3b' },
                    { question: 'Local API Key', answer: '' }
                ]
            }
        });

        const savedLocal = context.globalState.get('tarsConfiguration');
        assert.equal(savedLocal.llmType, 'local');
        assert.equal(savedLocal.localApiKey, null);
        assert.equal(savedLocal.apiKey, undefined);
        assert.equal(savedLocal.openaiApiKey, 'sk-fake-openai-123');

        // Switch Local (with token) -> OpenAI
        const panel2 = configureTars(context);
        await panel2.triggerMessage({
            type: 'modelConfig',
            value: {
                answers: [
                    { question: 'Provider', answer: 'local' },
                    { question: 'Endpoint URL', answer: 'http://localhost:1234/v1' },
                    { question: 'LLM', answer: 'qwen2.5-coder:7b' },
                    { question: 'Local API Key', answer: 'local-fake-token' }
                ]
            }
        });
        await panel2.triggerMessage({
            type: 'modelConfig',
            value: {
                answers: [
                    { question: 'Provider', answer: 'openai' },
                    { question: 'LLM', answer: 'gpt-4.1' },
                    { question: 'OpenAI API Key', answer: 'sk-fake-openai-456' }
                ]
            }
        });

        const savedOpenAI = context.globalState.get('tarsConfiguration');
        assert.equal(savedOpenAI.llmType, 'openai');
        assert.equal(savedOpenAI.openaiApiKey, 'sk-fake-openai-456');
        assert.equal(savedOpenAI.apiKey, 'sk-fake-openai-456');
        assert.equal(savedOpenAI.localApiKey, 'local-fake-token');

        // showConfig must never leak raw credentials
        const logged = [];
        const origLog = console.log;
        console.log = (...args) => logged.push(args.join(' '));
        try {
            showConfig(context);
        } finally {
            console.log = origLog;
        }
        assert.ok(logged.some(line => line.includes('******')));
        assert.ok(!logged.some(line => line.includes('sk-fake-openai-456') || line.includes('local-fake-token')));
    });

    await t.test('validates local URL and model name before saving and preserves previous configuration', async () => {
        resetSpies();
        const previousConfig = {
            llmName: 'gpt-4o',
            llmType: 'openai',
            apiKey: 'sk-fake-keep',
            openaiApiKey: 'sk-fake-keep'
        };
        const context = createContext({ tarsConfiguration: previousConfig });
        const panel = configureTars(context);

        await panel.triggerMessage({
            type: 'modelConfig',
            value: {
                answers: [
                    { question: 'Provider', answer: 'local' },
                    { question: 'Endpoint URL', answer: 'not-a-valid-url' },
                    { question: 'LLM', answer: 'llama3.2' },
                    { question: 'Local API Key', answer: '' }
                ]
            }
        });

        assert.deepEqual(context.globalState.get('tarsConfiguration'), previousConfig);
        assert.equal(errorMessages.length, 1);
        assert.match(errorMessages[0], /Invalid local Endpoint URL/);
        assert.equal(panel.postedMessages[0].type, 'validationError');

        await panel.triggerMessage({
            type: 'modelConfig',
            value: {
                answers: [
                    { question: 'Provider', answer: 'local' },
                    { question: 'Endpoint URL', answer: 'http://localhost:11434/v1' },
                    { question: 'LLM', answer: '   ' },
                    { question: 'Local API Key', answer: '' }
                ]
            }
        });

        assert.deepEqual(context.globalState.get('tarsConfiguration'), previousConfig);
        assert.equal(errorMessages.length, 2);
        assert.match(errorMessages[1], /Model Name/);
    });

    await t.test('supports saved OpenAI configs and local configs with empty or explicit token', async () => {
        resetSpies();
        activeTextEditor = createEditor();

        // 1. Legacy saved OpenAI config
        const openaiCtx = createContext({
            tarsConfiguration: { llmName: 'gpt-4o', llmType: 'openai', apiKey: 'sk-legacy-openai' },
            userMind: {}
        });
        assert.equal(await explainCodeCommand(openaiCtx), true);
        assert.deepEqual(createLLM.mock.calls[0].arguments, [LLMType.OPENAI, 'gpt-4o', 'sk-legacy-openai']);

        // 2. Local config with empty key
        resetSpies();
        const localNoKeyCtx = createContext({
            tarsConfiguration: {
                llmName: 'qwen2.5-coder:3b',
                llmType: 'local',
                endpointUrl: 'http://localhost:11434/v1',
                localApiKey: null,
                openaiApiKey: 'sk-should-not-leak'
            },
            userMind: {}
        });
        assert.equal(await explainCodeCommand(localNoKeyCtx), true);
        assert.deepEqual(createLLM.mock.calls[0].arguments, [
            LLMType.LOCAL,
            'qwen2.5-coder:3b',
            null,
            { endpointUrl: 'http://localhost:11434/v1' }
        ]);

        // 3. Local config with explicit local token
        resetSpies();
        const localTokenCtx = createContext({
            tarsConfiguration: {
                llmName: 'qwen2.5-coder:7b',
                llmType: 'local',
                endpointUrl: 'http://localhost:1234/v1',
                localApiKey: 'lm-studio-fake-token',
                openaiApiKey: 'sk-should-not-leak'
            },
            userMind: {}
        });
        assert.equal(await explainCodeCommand(localTokenCtx), true);
        assert.deepEqual(createLLM.mock.calls[0].arguments, [
            LLMType.LOCAL,
            'qwen2.5-coder:7b',
            'lm-studio-fake-token',
            { endpointUrl: 'http://localhost:1234/v1' }
        ]);
    });

    await t.test('prompts before using an unverified legacy key in an old local configuration', async () => {
        resetSpies();
        activeTextEditor = createEditor();

        // User cancels / dismisses
        const cancelCtx = createContext({
            tarsConfiguration: {
                llmName: 'llama3.2',
                llmType: 'local',
                endpointUrl: 'http://localhost:11434/v1',
                apiKey: 'sk-ambiguous-key'
            },
            userMind: {}
        });
        nextWarningChoice = undefined;
        assert.equal(await explainCodeCommand(cancelCtx), false);
        assert.equal(warningCalls.length, 1);
        assert.equal(createLLM.mock.callCount(), 0);

        // User chooses Clear Key
        resetSpies();
        const clearCtx = createContext({
            tarsConfiguration: {
                llmName: 'llama3.2',
                llmType: 'local',
                endpointUrl: 'http://localhost:11434/v1',
                apiKey: 'sk-ambiguous-key'
            },
            userMind: {}
        });
        nextWarningChoice = 'Clear Key';
        assert.equal(await explainCodeCommand(clearCtx), true);
        assert.equal(createLLM.mock.calls[0].arguments[2], null);
        assert.equal(clearCtx.globalState.get('tarsConfiguration').localApiKey, null);
        assert.equal(clearCtx.globalState.get('tarsConfiguration').apiKey, undefined);

        // User chooses Use as Local Key
        resetSpies();
        const confirmCtx = createContext({
            tarsConfiguration: {
                llmName: 'llama3.2',
                llmType: 'local',
                endpointUrl: 'http://localhost:11434/v1',
                apiKey: 'local-legacy-token'
            },
            userMind: {}
        });
        nextWarningChoice = 'Use as Local Key';
        assert.equal(await explainCodeCommand(confirmCtx), true);
        assert.equal(createLLM.mock.calls[0].arguments[2], 'local-legacy-token');
        assert.equal(confirmCtx.globalState.get('tarsConfiguration').localApiKey, 'local-legacy-token');
    });

    await t.test('first launch opens Configure TARS and exits without reading unsaved config or showing Task Completed!', async () => {
        resetSpies();
        activeTextEditor = createEditor();
        const context = createContext({});
        activate(context);
        const explainCmd = registeredCommands.get('tars.explain-code');

        await explainCmd();

        assert.equal(webviewPanels.length, 1);
        assert.equal(webviewPanels[0].title, 'TARS Configuration');
        assert.ok(!infoMessages.includes('Task Completed!'));
        assert.equal(createLLM.mock.callCount(), 0);
    });

    await t.test('shows Task Completed! only on success and never on editor/URL/connection/unusable errors', async () => {
        resetSpies();
        const context = createContext({
            tarsConfiguration: {
                llmName: 'qwen2.5-coder:3b',
                llmType: 'local',
                endpointUrl: 'http://localhost:11434/v1',
                localApiKey: null
            },
            userMind: {}
        });
        activate(context);
        const explainCmd = registeredCommands.get('tars.explain-code');

        // 1. No active editor
        activeTextEditor = null;
        await explainCmd();
        assert.ok(!infoMessages.includes('Task Completed!'));
        assert.equal(errorMessages.length, 1);

        // 2. Invalid URL in saved config
        resetSpies();
        activeTextEditor = createEditor();
        const badUrlCtx = createContext({
            tarsConfiguration: {
                llmName: 'qwen2.5-coder:3b',
                llmType: 'local',
                endpointUrl: 'invalid-url',
                localApiKey: null
            },
            userMind: {}
        });
        registeredCommands.clear();
        activate(badUrlCtx);
        await registeredCommands.get('tars.explain-code')();
        assert.ok(!infoMessages.includes('Task Completed!'));
        assert.equal(errorMessages.length, 1);

        // 3. Connection error
        resetSpies();
        registeredCommands.clear();
        activate(context);
        mockInvokeBehavior = async () => {
            throw new Error('connect ECONNREFUSED 127.0.0.1:11434');
        };
        await registeredCommands.get('tars.explain-code')();
        assert.ok(!infoMessages.includes('Task Completed!'));
        assert.ok(errorMessages.some(msg => msg.includes('ECONNREFUSED')));

        // 4. Unusable (empty) response
        resetSpies();
        mockInvokeBehavior = async () => ({ results: [] });
        await registeredCommands.get('tars.explain-code')();
        assert.ok(!infoMessages.includes('Task Completed!'));
        assert.ok(errorMessages.some(msg => msg.includes('unusable response')));
        assert.equal(cache.size, 0);

        // 5. Success
        resetSpies();
        await registeredCommands.get('tars.explain-code')();
        assert.ok(infoMessages.includes('Task Completed!'));
        assert.equal(errorMessages.length, 0);
        assert.equal(decorations.length, 1);
        assert.equal(cache.size, 1);
    });

    await t.test('rejects an unrelated explanation and replaces an unusable entry from the old cache', async () => {
        resetSpies();
        activeTextEditor = createEditor();
        const context = createContext({
            tarsConfiguration: {
                llmName: 'qwen2.5-coder:3b',
                llmType: 'local',
                endpointUrl: 'http://localhost:11434/v1',
                localApiKey: null
            },
            userMind: {}
        });
        activate(context);
        const explainCmd = registeredCommands.get('tars.explain-code');
        const unrelated = { text: 'const unknown = 42;', description: 'Unrelated code.' };
        mockInvokeBehavior = async schema => schema.parse({ results: [unrelated] });

        await explainCmd();

        assert.ok(errorMessages.some(message => message.includes('no explanation matches the code')));
        assert.ok(!infoMessages.includes('Task Completed!'));
        assert.equal(decorations.length, 0);
        assert.equal(cache.size, 0);

        mockInvokeBehavior = async schema => schema.parse({ results: [explanation] });
        await explainCmd();
        assert.equal(createLLM.mock.callCount(), 2);
        assert.equal(cache.size, 1);
        assert.ok(infoMessages.includes('Task Completed!'));

        const [cacheKey] = cache.keys();
        cache.set(cacheKey, [unrelated]);
        await explainCmd();
        assert.equal(createLLM.mock.callCount(), 3);
        assert.deepEqual(cache.get(cacheKey), [explanation]);
    });

    await t.test('shows matching explanations from a partial response and skips caching it', async () => {
        resetSpies();
        activeTextEditor = createEditor();
        const context = createContext({
            tarsConfiguration: {
                llmName: 'qwen2.5-coder:3b',
                llmType: 'local',
                endpointUrl: 'http://localhost:11434/v1',
                localApiKey: null
            },
            userMind: {}
        });
        activate(context);
        mockInvokeBehavior = async schema => schema.parse({
            results: [explanation, { text: 'const unknown = 42;', description: 'Unrelated code.' }]
        });

        await registeredCommands.get('tars.explain-code')();

        assert.equal(decorations.length, 1);
        assert.ok(warningCalls.some(({ msg }) => msg.includes('part of the model')));
        assert.ok(!infoMessages.includes('Task Completed!'));
        assert.equal(cache.size, 0);
    });

});
