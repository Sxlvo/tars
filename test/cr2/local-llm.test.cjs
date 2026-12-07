const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const Module = require('node:module');

// Mock vscode module for standalone Node.js test execution
const origRequire = Module.prototype.require;
const shownErrors = [];
const shownInfos = [];
Module.prototype.require = function (modulePath) {
    if (modulePath === 'vscode') {
        return {
            window: {
                showErrorMessage: (msg) => shownErrors.push(msg),
                showInformationMessage: (msg) => shownInfos.push(msg),
                createTextEditorDecorationType: () => ({ dispose: () => {} }),
                activeColorTheme: { kind: 1 },
                ColorThemeKind: { Dark: 2, HighContrast: 3 },
                activeTextEditor: null
            },
            Range: class { constructor(a, b, c, d) { Object.assign(this, { a, b, c, d }); } },
            ViewColumn: { One: 1 }
        };
    }
    return origRequire.apply(this, arguments);
};

const { LLMFactory } = require('../../src/agent/llmFactory');
const { LLMType } = require('../../src/agent/agentState');
const { agent } = require('../../src/agent/agent');
const { RunnableLambda } = require('@langchain/core/runnables');

describe('CR2 - Support for Local Open-Weight LLMs', () => {

    it('LLMFactory creates ChatOpenAI with baseURL and fallback apiKey for LOCAL', async () => {
        const client = await LLMFactory.createLLM(
            LLMType.LOCAL,
            'llama3.2',
            null,
            { endpointUrl: 'http://localhost:11434/v1/' }
        );
        assert.ok(client);
        assert.equal(client.model, 'llama3.2');
        assert.equal(client.clientConfig?.baseURL, 'http://localhost:11434/v1');
        assert.equal(client.apiKey, 'local-no-key');
    });

    it('LLMFactory preserves explicit apiKey for LOCAL when provided', async () => {
        const client = await LLMFactory.createLLM(
            LLMType.LOCAL,
            'qwen2.5-coder:7b',
            'lm-studio-token',
            { endpointUrl: 'http://localhost:1234/v1' }
        );
        assert.equal(client.model, 'qwen2.5-coder:7b');
        assert.equal(client.clientConfig?.baseURL, 'http://localhost:1234/v1');
        assert.equal(client.apiKey, 'lm-studio-token');
    });

    it('LLMFactory validates missing or invalid endpointUrl and modelName for LOCAL', async () => {
        await assert.rejects(
            () => LLMFactory.createLLM(LLMType.LOCAL, 'llama3.2', null, {}),
            /endpoint URL is required/
        );
        await assert.rejects(
            () => LLMFactory.createLLM(LLMType.LOCAL, 'llama3.2', null, { endpointUrl: 'not-a-url' }),
            /Invalid local LLM endpoint URL/
        );
        await assert.rejects(
            () => LLMFactory.createLLM(LLMType.LOCAL, 'llama3.2', null, { endpointUrl: 'ftp://localhost:11434/v1' }),
            /Unsupported protocol/
        );
        await assert.rejects(
            () => LLMFactory.createLLM(LLMType.LOCAL, '', null, { endpointUrl: 'http://localhost:11434/v1' }),
            /model name is required/
        );
    });

    it('planner uses withStructuredOutput without strict:true for LOCAL and falls back to JSON parsing', async () => {
        const originalCreateLLM = LLMFactory.createLLM;
        let receivedOptions = null;
        let structuredOptions = 'unset';

        LLMFactory.createLLM = async (_type, _model, _key, options) => {
            receivedOptions = options;
            const runnable = RunnableLambda.from(async () => ({
                content: '```json\n{"results":[{"text":"const x = 1;","description":"Assigns 1 to x."}]}\n```'
            }));
            runnable.withStructuredOutput = (_schema, opts) => {
                structuredOptions = opts;
                return RunnableLambda.from(async () => {
                    throw new Error('response_format json_schema not supported');
                });
            };
            return runnable;
        };

        try {
            const compiled = agent.compile();
            const result = await compiled.invoke({
                modelName: 'llama3.2',
                inputCode: 'const x = 1;',
                llmType: LLMType.LOCAL,
                endpointUrl: 'http://localhost:11434/v1',
                maxAttempts: 3,
                userProfile: 'Beginner',
                llmAPI: null,
                importedConstructs: {},
                documentationContext: ''
            });

            assert.deepEqual(receivedOptions, { endpointUrl: 'http://localhost:11434/v1' });
            assert.equal(structuredOptions, undefined);
            assert.equal(result.syntaxCheckMessage, 'OK');
            assert.deepEqual(result.outputStructure, [
                { text: 'const x = 1;', description: 'Assigns 1 to x.' }
            ]);
        } finally {
            LLMFactory.createLLM = originalCreateLLM;
        }
    });
});
