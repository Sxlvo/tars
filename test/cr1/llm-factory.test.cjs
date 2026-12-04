const assert = require('node:assert/strict');
const Module = require('node:module');
const { test } = require('node:test');
const { RunnableLambda } = require('@langchain/core/runnables');

test('CR1 uses LLMFactory in the OpenAI explanation flow', async (t) => {
    const code = 'const score = count * 2;';
    const explanation = { text: code, description: 'Doubles the count.' };
    const config = { llmName: 'gpt-4o', apiKey: 'mock-key' };
    const clientOptions = [];
    const structuredOptions = [];
    const errors = [];
    const decorations = [];
    const cache = new Map();
    let responseError;
    let invocations = 0;

    class MockChatOpenAI {
        constructor(options) {
            clientOptions.push(options);
        }

        withStructuredOutput(schema, options) {
            structuredOptions.push(options);
            return RunnableLambda.from(() => {
                invocations += 1;
                if (responseError) throw responseError;
                return schema.parse({ results: [{ ...explanation, text: `  ${code}` }] });
            });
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

    const vscode = {
        Position,
        Range,
        ColorThemeKind: { Dark: 2, HighContrast: 3 },
        window: {
            activeTextEditor: {
                selection: { isEmpty: false },
                document: {
                    getText: () => code,
                    positionAt: offset => new Position(0, offset),
                    lineAt: () => ({ text: code }),
                },
                setDecorations: (type, ranges) => decorations.push({ type, ranges }),
            },
            activeColorTheme: { kind: 1 },
            createTextEditorDecorationType: options => options,
            showInformationMessage: () => {},
            showErrorMessage: message => errors.push(message),
        },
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
                    storeExplanation: (key, value) => cache.set(key, value),
                };
            }
        }
        return load.call(this, request, parent, isMain);
    });

    const fetch = t.mock.method(globalThis, 'fetch', () => {
        throw new Error('Unexpected network request');
    });
    const { LLMFactory } = require('../../src/agent/llmFactory');
    const createLLM = t.mock.method(LLMFactory, 'createLLM');
    const { LLMType } = require('../../src/agent/agentState');
    const { agent } = require('../../src/agent/agent');
    const { explainCodeCommand } = require('../../src/commands/explainCodeCommand');
    const { decoratedIndexes } = require('../../src/utils/extensionUtils');

    const graph = agent.compile();
    const state = {
        llmType: LLMType.OPENAI,
        modelName: config.llmName,
        llmAPI: config.apiKey,
        inputCode: code,
        userProfile: 'Beginner',
        importedConstructs: {},
    };

    await t.test('planner awaits the factory and preserves options and structured results', async () => {
        const result = await graph.invoke(state);

        assert.deepEqual(createLLM.mock.calls.map(call => call.arguments), [
            [LLMType.OPENAI, config.llmName, config.apiKey],
        ]);
        assert.deepEqual(clientOptions, [{
            apiKey: config.apiKey, model: config.llmName, temperature: 0, maxTokens: 10000, maxRetries: 5,
        }]);
        assert.deepEqual(structuredOptions, [{ strict: true }]);
        assert.equal(result.syntaxCheckMessage, 'OK');
        assert.deepEqual(JSON.parse(result.outputString), [explanation]);
        assert.deepEqual(result.outputStructure, [explanation]);
    });

    for (const savedType of ['openai', 'api']) {
        await t.test(`Explain Code uses OpenAI for saved type "${savedType}"`, async () => {
            cache.clear();
            decorations.length = 0;
            decoratedIndexes.length = 0;
            createLLM.mock.resetCalls();
            const previousInvocations = invocations;
            const context = {
                globalState: {
                    get: key => key === 'tarsConfiguration' ? { ...config, llmType: savedType } : {},
                },
            };

            await explainCodeCommand(context);

            assert.deepEqual(createLLM.mock.calls.map(call => call.arguments), [
                [LLMType.OPENAI, config.llmName, config.apiKey],
            ]);
            assert.deepEqual([...cache.values()], [[explanation]]);
            assert.equal(decorations.length, 1);
            assert.equal(decorations[0].type.after.contentText.trim(), explanation.description);

            await explainCodeCommand(context);
            assert.equal(createLLM.mock.callCount(), 1);
            assert.equal(invocations, previousInvocations + 1);
        });
    }

    await t.test('the graph reports a failed model invocation', async () => {
        responseError = new Error('Mock model failure');
        await assert.rejects(graph.invoke(state), /Mock model failure/);
        assert.equal(errors.length, 1);
        assert.match(errors[0], /Mock model failure/);
    });

    assert.equal(fetch.mock.callCount(), 0);
});
