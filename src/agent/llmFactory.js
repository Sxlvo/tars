const { ChatOllama } = require("@langchain/ollama");
const { ChatOpenAI } = require("@langchain/openai");
const { AsyncLocalStorage } = require("node:async_hooks");
const { logger } = require("../utils/logger");
const { LLMType } = require("./agentState");
const vscode = require('vscode');
const fetch = require('node-fetch');

const httpUsageTapStorage = new AsyncLocalStorage();

function runWithHttpUsageTap(onHttpUsage, fn) {
    if (typeof onHttpUsage !== "function") {
        return fn();
    }
    return httpUsageTapStorage.run(onHttpUsage, fn);
}

const LLMFactory = {
    createLLM: async function (llmType, modelName, apiKey, options = {}) {
        const activeUsageTap = typeof options?.onHttpUsage === "function"
            ? options.onHttpUsage
            : httpUsageTapStorage.getStore() || null;
        const buildFetchOptions = () => {
            if (!activeUsageTap || typeof globalThis.fetch !== "function") {
                return {};
            }
            const baseFetch = globalThis.fetch.bind(globalThis);
            const wrappedFetch = async (url, init) => {
                const response = await baseFetch(url, init);
                try {
                    const cloned = response.clone();
                    const text = await cloned.text();
                    if (text) {
                        const parsed = JSON.parse(text);
                        if (parsed && typeof parsed === "object" && "usage" in parsed) {
                            activeUsageTap(parsed.usage);
                        }
                    }
                } catch {
                    // Non-JSON or streaming payload: ignore usage tap without affecting response
                }
                return response;
            };
            return { fetch: wrappedFetch };
        };

        switch (llmType) {
            // case LLMType.OLLAMA:
            //     return await initializeOllamaModel(modelName);

            case LLMType.OPENAI: {
                const fetchConfig = buildFetchOptions();
                return new ChatOpenAI({
                    apiKey: apiKey,
                    model: modelName,
                    temperature: 0,
                    maxTokens: 10000,
                    maxRetries: 5,
                    ...(Object.keys(fetchConfig).length > 0 ? { configuration: fetchConfig } : {})
                });
            }

            case LLMType.LOCAL: {
                const rawUrl = options?.endpointUrl;
                if (!rawUrl || typeof rawUrl !== "string" || !rawUrl.trim()) {
                    throw new Error("Local LLM endpoint URL is required.");
                }
                let parsedUrl;
                try {
                    parsedUrl = new URL(rawUrl.trim());
                } catch {
                    throw new Error(`Invalid local LLM endpoint URL: ${rawUrl}`);
                }
                if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
                    throw new Error(`Unsupported protocol for local LLM endpoint: ${parsedUrl.protocol}`);
                }
                if (!modelName || typeof modelName !== "string" || !modelName.trim()) {
                    throw new Error("Local LLM model name is required.");
                }

                const normalizedBaseUrl = rawUrl.trim().replace(/\/+$/, "");
                const effectiveApiKey = (apiKey && typeof apiKey === "string" && apiKey.trim())
                    ? apiKey.trim()
                    : "local-no-key";

                return new ChatOpenAI({
                    apiKey: effectiveApiKey,
                    model: modelName.trim(),
                    temperature: 0,
                    maxTokens: 10000,
                    maxRetries: 2,
                    configuration: {
                        baseURL: normalizedBaseUrl,
                        ...buildFetchOptions()
                    }
                });
            }

            case LLMType.DEEPSEEK: {
                const fetchConfig = buildFetchOptions();
                return new ChatOpenAI({
                    apiKey: apiKey,
                    model: modelName,
                    temperature: 0,
                    maxTokens: 1000,
                    maxRetries: 5,
                    ...(Object.keys(fetchConfig).length > 0 ? { configuration: fetchConfig } : {})
                });
            }

            default:
                throw new Error("No valid LLM type provided.");
        }
    }
};

module.exports = { LLMFactory, runWithHttpUsageTap };


async function initializeOllamaModel(modelName) {
    try {
        // 1. Verifica se Ollama è attivo
        const pingResponse = await fetch('http://localhost:11434');
        if (!pingResponse.ok) {
            vscode.window.showErrorMessage("Ollama is not running on http://localhost:11434");
            return null;
        }

        // 2. Ottieni la lista dei modelli
        const tagsRes = await fetch('http://localhost:11434/api/tags');
        const tagsJson = await tagsRes.json();
        const availableModels = tagsJson.models.map((m) => m.name);

        if (!availableModels.includes(modelName)) {
            vscode.window.showInformationMessage(`Pulling Ollama model: ${modelName}\n It may require some time.`);
            const pullRes = await fetch('http://localhost:11434/api/pull', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: modelName })
            });

            if (!pullRes.ok) {
                console.log("ERRORE QUANDO PULLO KING")
                throw new Error("Errore durante il download del modello.");
            }

            vscode.window.showInformationMessage(`Model "${modelName}" successfully downloaded.`);
        }

        return new ChatOllama({
            baseUrl: "http://localhost:11434",
            model: modelName,
            temperature: 0
        });

    } catch (err) {
        vscode.window.showErrorMessage("Errore con Ollama: " + err.message);
        return null;
    }
}
