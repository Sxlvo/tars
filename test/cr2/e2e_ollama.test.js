const assert = require('node:assert/strict');
const Module = require('node:module');

// Mock vscode module if running in standalone Node.js environment
try {
    require('vscode');
} catch {
    const origRequire = Module.prototype.require;
    Module.prototype.require = function (modulePath) {
        if (modulePath === 'vscode') {
            return {
                window: {
                    showErrorMessage: (msg) => console.error('[VSCode Error]', msg),
                    showInformationMessage: (msg) => console.log('[VSCode Info]', msg),
                    createTextEditorDecorationType: () => ({ dispose: () => {} }),
                    activeColorTheme: { kind: 1 },
                    ColorThemeKind: { Dark: 2, HighContrast: 3 }
                },
                Range: class { constructor(a, b, c, d) { Object.assign(this, { a, b, c, d }); } }
            };
        }
        return origRequire.apply(this, arguments);
    };
}

const { agent } = require('../../src/agent/agent');
const { LLMType } = require('../../src/agent/agentState');

async function runEndToEndLocalTest() {
    const endpointUrl = process.env.LOCAL_LLM_URL || 'http://localhost:11434/v1';
    const modelName = process.env.LOCAL_LLM_MODEL || 'qwen2.5-coder:3b';

    console.log('=== CR2 E2E: End-to-End Local LLM Test ===');
    console.log(`1. Endpoint: ${endpointUrl}`);
    console.log(`2. Modello:  ${modelName}`);
    console.log('3. Compilazione del grafo LangGraph...');
    const agentInstance = agent.compile();

    const sampleCode = `
function calcolaSconto(prezzo, percentuale) {
    if (percentuale <= 0) {
        return prezzo;
    }
    const sconto = (prezzo * percentuale) / 100;
    return prezzo - sconto;
}
`.trim();

    const userProfileString = `User profile:
- experience: Intermediate
- role: Software Engineering Student
- purpose: Understanding code structure
- explanation style: Clear, conceptual
- languages: JavaScript
- goal: Learn software evolution
- tone: Professional`;

    console.log('4. Invocazione di agentInstance.invoke() verso il server locale...');
    const startTime = Date.now();

    try {
        const response = await agentInstance.invoke({
            modelName,
            inputCode: sampleCode,
            llmType: LLMType.LOCAL,
            endpointUrl,
            maxAttempts: 3,
            userProfile: userProfileString,
            llmAPI: null,
            importedConstructs: {},
            documentationContext: ''
        });

        const elapsedMs = Date.now() - startTime;
        console.log(`5. Risposta ricevuta in ${elapsedMs} ms!`);
        console.log('6. syntaxCheckMessage:', response.syntaxCheckMessage);

        assert.equal(response.syntaxCheckMessage, 'OK');
        assert.ok(Array.isArray(response.outputStructure));
        assert.ok(response.outputStructure.length > 0);

        console.log('7. Spiegazioni generate:');
        console.log(JSON.stringify(response.outputStructure, null, 2));
        console.log('\n✅ TEST E2E LOCALE PASSATO!');
    } catch (err) {
        console.error('❌ ERRORE durante la chiamata locale:', err.message);
        process.exit(1);
    }
}

runEndToEndLocalTest();
