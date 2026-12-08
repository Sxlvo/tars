const vscode = require('vscode');

/**
 * Validates provider configuration fields before saving or executing.
 * @param {{ provider: string, llmName?: string|null, endpointUrl?: string|null, openaiApiKey?: string|null, localApiKey?: string|null }} input
 * @returns {{ valid: boolean, error?: string, llmName?: string, endpointUrl?: string|null, openaiApiKey?: string|null, localApiKey?: string|null }}
 */
function validateConfigurationInput({ provider, llmName, endpointUrl, openaiApiKey, localApiKey }) {
    const normalizedModel = typeof llmName === "string" ? llmName.trim() : "";

    if (provider === "local") {
        const rawUrl = typeof endpointUrl === "string" ? endpointUrl.trim() : "";
        if (!rawUrl) {
            return { valid: false, error: "Please insert a valid local Endpoint URL (e.g. http://localhost:11434/v1)." };
        }
        let parsedUrl;
        try {
            parsedUrl = new URL(rawUrl);
        } catch {
            return { valid: false, error: `Invalid local Endpoint URL: ${rawUrl}` };
        }
        if ((parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") || !parsedUrl.hostname) {
            return { valid: false, error: `Unsupported local Endpoint URL protocol: ${parsedUrl.protocol}. Use http:// or https://.` };
        }
        if (!normalizedModel) {
            return { valid: false, error: "Please insert the local Model Name." };
        }

        const normalizedLocalKey = typeof localApiKey === "string" && localApiKey.trim()
            ? localApiKey.trim()
            : null;

        return {
            valid: true,
            llmName: normalizedModel,
            endpointUrl: rawUrl,
            localApiKey: normalizedLocalKey
        };
    }

    if (!normalizedModel) {
        return { valid: false, error: "Please select an OpenAI model." };
    }
    const normalizedOpenaiKey = typeof openaiApiKey === "string" ? openaiApiKey.trim() : "";
    if (!normalizedOpenaiKey) {
        return { valid: false, error: "Please insert your OpenAI API Key." };
    }

    return {
        valid: true,
        llmName: normalizedModel,
        openaiApiKey: normalizedOpenaiKey
    };
}

/**
 * Tars configuration command
 * @param {vscode.ExtensionContext} context
 */
function configureTars(context) {
    const panel = vscode.window.createWebviewPanel(
        "configuration",
        "TARS Configuration",
        vscode.ViewColumn.One,
        { enableScripts: true }
    );

    const existingConfig = getSavedConfig(context);
    panel.webview.html = viewPanel(existingConfig);

    panel.webview.onDidReceiveMessage(
        async (message) => {
            if (message.type === "modelConfig") {
                const answers = Array.isArray(message.value?.answers) ? message.value.answers : [];
                const provider = answers.find(x => x.question === "Provider")?.answer === "local" ? "local" : "openai";
                const llmName = answers.find(x => x.question === "LLM")?.answer?.trim() || "";
                const openaiApiKey = answers.find(x => x.question === "OpenAI API Key")?.answer?.trim() || "";
                const localApiKey = answers.find(x => x.question === "Local API Key")?.answer?.trim() || "";
                const endpointUrl = answers.find(x => x.question === "Endpoint URL")?.answer?.trim() || "";

                const validation = validateConfigurationInput({
                    provider,
                    llmName,
                    endpointUrl,
                    openaiApiKey,
                    localApiKey
                });

                if (!validation.valid) {
                    vscode.window.showErrorMessage(validation.error);
                    if (typeof panel.webview.postMessage === "function") {
                        panel.webview.postMessage({ type: "validationError", message: validation.error });
                    }
                    return;
                }

                const currentSaved = getSavedConfig(context);
                const preservedOpenaiApiKey = currentSaved?.openaiApiKey
                    ?? (currentSaved?.llmType !== "local" ? currentSaved?.apiKey : null)
                    ?? null;
                const preservedLocalApiKey = currentSaved?.localApiKey ?? null;
                const preservedEndpointUrl = currentSaved?.endpointUrl ?? null;

                const config = provider === "local"
                    ? {
                        llmName: validation.llmName,
                        llmType: "local",
                        endpointUrl: validation.endpointUrl,
                        localApiKey: validation.localApiKey,
                        ...(preservedOpenaiApiKey ? { openaiApiKey: preservedOpenaiApiKey } : {})
                    }
                    : {
                        llmName: validation.llmName,
                        llmType: "openai",
                        apiKey: validation.openaiApiKey,
                        openaiApiKey: validation.openaiApiKey,
                        ...(preservedLocalApiKey !== null ? { localApiKey: preservedLocalApiKey } : {}),
                        ...(preservedEndpointUrl ? { endpointUrl: preservedEndpointUrl } : {})
                    };

                await context.globalState.update("tarsConfiguration", config);

                vscode.window.showInformationMessage("Configuration saved!");
            }
        },
        undefined,
        context.subscriptions
    );

    return panel;
}

function viewPanel(existingConfig = null) {
    const initialProvider = existingConfig?.llmType === "local" ? "local" : "openai";
    const initialOpenaiModel = initialProvider === "openai" ? (existingConfig?.llmName || "gpt-4o") : "gpt-4o";
    const initialLocalModel = initialProvider === "local" ? (existingConfig?.llmName || "") : "";
    const initialEndpoint = existingConfig?.endpointUrl || "http://localhost:11434/v1";
    const initialOpenaiApiKey = existingConfig?.openaiApiKey
        ?? (existingConfig?.llmType !== "local" ? (existingConfig?.apiKey || "") : "");
    const initialLocalApiKey = existingConfig?.localApiKey ?? "";
    const hasUnverifiedLegacyLocalKey = existingConfig?.llmType === "local"
        && Boolean(existingConfig?.apiKey)
        && existingConfig?.localApiKey === undefined;

    const escapeAttr = (val) => String(val ?? "").replace(/"/g, "&quot;");

    return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>TARS Configuration</title>

        <style>
            body {
                font-family: sans-serif;
                padding: 20px;
                background-color: #1e1e1e;
                color: #ffffff;
            }

            h2 { color: #4fc3f7; }

            label {
                display: block;
                margin-top: 15px;
                font-weight: bold;
            }

            input, select {
                width: 100%;
                padding: 10px;
                margin-top: 5px;
                box-sizing: border-box;
                border-radius: 6px;
                border: 1px solid #555;
                background-color: #2d2d2d;
                color: white;
            }

            button {
                margin-top: 25px;
                padding: 12px;
                background-color: #007acc;
                color: white;
                border: none;
                border-radius: 6px;
                cursor: pointer;
                width: 100%;
            }

            button:hover {
                background-color: #005fa3;
            }

            .container {
                max-width: 500px;
                margin: auto;
            }

            .description {
                font-size: 12px;
                color: #bbbbbb;
                margin-top: 5px;
            }

            .hidden {
                display: none;
            }

            .error {
                margin-top: 15px;
                padding: 10px 12px;
                border-radius: 6px;
                background-color: #5a1d1d;
                border: 1px solid #f48771;
                color: #ffd7d0;
                font-size: 13px;
            }

            .warning {
                margin-top: 12px;
                padding: 10px 12px;
                border-radius: 6px;
                background-color: #4d3b14;
                border: 1px solid #cca700;
                color: #ffeaa7;
                font-size: 12px;
            }
        </style>
    </head>

    <body>
        <div class="container">
            <h2>TARS LLM Configuration</h2>

            <label for="provider">Provider</label>
            <select id="provider" onchange="toggleProviderFields()">
                <option value="openai" ${initialProvider === "openai" ? "selected" : ""}>OpenAI (Cloud)</option>
                <option value="local" ${initialProvider === "local" ? "selected" : ""}>Local / OpenAI-compatible (Ollama, LM Studio)</option>
            </select>
            <div class="description">
                Choose between OpenAI cloud API or a local OpenAI-compatible server.
            </div>

            <div id="openaiFields" class="${initialProvider === "local" ? "hidden" : ""}">
                <label for="llmName">OpenAI Model</label>
                <select id="llmName">
                    <option value="gpt-4o" ${initialOpenaiModel === "gpt-4o" ? "selected" : ""}>GPT-4o</option>
                    <option value="gpt-4.1" ${initialOpenaiModel === "gpt-4.1" ? "selected" : ""}>GPT-4.1</option>
                    <option value="gpt-4.1-mini" ${initialOpenaiModel === "gpt-4.1-mini" ? "selected" : ""}>GPT-4.1 Mini</option>
                    <option value="gpt-4-turbo" ${initialOpenaiModel === "gpt-4-turbo" ? "selected" : ""}>GPT-4 Turbo</option>
                    <option value="gpt-3.5-turbo" ${initialOpenaiModel === "gpt-3.5-turbo" ? "selected" : ""}>GPT-3.5 Turbo</option>
                </select>
                <div class="description">
                    Select the OpenAI model to use inside TARS.
                </div>

                <label for="openaiApiKey">OpenAI API Key</label>
                <input type="password" id="openaiApiKey" value="${escapeAttr(initialOpenaiApiKey)}" placeholder="sk-...">
                <div class="description">
                    Your OpenAI API key will be stored inside VSCode global state.
                </div>
            </div>

            <div id="localFields" class="${initialProvider === "local" ? "" : "hidden"}">
                <label for="endpointUrl">Endpoint URL</label>
                <input type="text" id="endpointUrl" value="${escapeAttr(initialEndpoint)}" placeholder="http://localhost:11434/v1">
                <div class="description">
                    OpenAI-compatible base URL (e.g. Ollama: http://localhost:11434/v1, LM Studio: http://localhost:1234/v1).
                </div>

                <label for="localModelName">Model Name</label>
                <input type="text" id="localModelName" value="${escapeAttr(initialLocalModel)}" placeholder="e.g. llama3.2, qwen2.5-coder:7b">
                <div class="description">
                    Enter the exact model identifier served by your local runtime.
                </div>

                <label for="localApiKey">Local API Key / Token (Optional)</label>
                <input type="password" id="localApiKey" value="${escapeAttr(initialLocalApiKey)}" placeholder="Optional local token">
                <div class="description">
                    Optional for local servers. Leave empty if no authentication is required.
                </div>
                ${hasUnverifiedLegacyLocalKey ? `
                <div class="warning" id="legacyKeyWarning">
                    A previously saved API key could not be verified as a local credential and was not pre-filled. Leave empty if your local server needs no key, or re-enter your local token.
                </div>` : ""}
            </div>

            <div id="errorBox" class="error hidden"></div>

            <button onclick="submitConfig()">Save configuration</button>
        </div>

        <script>
            const vscode = acquireVsCodeApi();

            function showError(message) {
                const errorBox = document.getElementById("errorBox");
                errorBox.textContent = message;
                errorBox.classList.remove("hidden");
            }

            function clearError() {
                const errorBox = document.getElementById("errorBox");
                errorBox.textContent = "";
                errorBox.classList.add("hidden");
            }

            function toggleProviderFields() {
                clearError();
                const provider = document.getElementById("provider").value;
                const openaiFields = document.getElementById("openaiFields");
                const localFields = document.getElementById("localFields");

                if (provider === "local") {
                    openaiFields.classList.add("hidden");
                    localFields.classList.remove("hidden");
                } else {
                    openaiFields.classList.remove("hidden");
                    localFields.classList.add("hidden");
                }
            }

            function isValidHttpUrl(value) {
                try {
                    const parsed = new URL(value);
                    return (parsed.protocol === "http:" || parsed.protocol === "https:") && Boolean(parsed.hostname);
                } catch {
                    return false;
                }
            }

            window.addEventListener("message", (event) => {
                if (event.data && event.data.type === "validationError" && event.data.message) {
                    showError(event.data.message);
                }
            });

            function submitConfig() {
                clearError();
                const provider = document.getElementById("provider").value;

                if (provider === "local") {
                    const endpointUrl = document.getElementById("endpointUrl").value.trim();
                    const localModelName = document.getElementById("localModelName").value.trim();
                    const localApiKey = document.getElementById("localApiKey").value.trim();

                    if (!isValidHttpUrl(endpointUrl)) {
                        showError("Please insert a valid http:// or https:// Endpoint URL.");
                        return;
                    }
                    if (!localModelName) {
                        showError("Please insert the local Model Name.");
                        return;
                    }

                    vscode.postMessage({
                        type: "modelConfig",
                        value: {
                            answers: [
                                { question: "Provider", answer: "local" },
                                { question: "Endpoint URL", answer: endpointUrl },
                                { question: "LLM", answer: localModelName },
                                { question: "Local API Key", answer: localApiKey }
                            ]
                        }
                    });
                    return;
                }

                const llmName = document.getElementById("llmName").value;
                const openaiApiKey = document.getElementById("openaiApiKey").value.trim();
                if (!openaiApiKey) {
                    showError("Please insert your OpenAI API Key.");
                    return;
                }

                vscode.postMessage({
                    type: "modelConfig",
                    value: {
                        answers: [
                            { question: "Provider", answer: "openai" },
                            { question: "LLM", answer: llmName },
                            { question: "OpenAI API Key", answer: openaiApiKey }
                        ]
                    }
                });
            }
        </script>
    </body>
    </html>
    `;
}

/**
 * Recupera config salvata
 */
function getSavedConfig(context) {
    return context.globalState.get("tarsConfiguration") || null;
}

/**
 * Flush config
 */
async function flushConfiguration(context) {
    await context.globalState.update("tarsConfiguration", undefined);
    vscode.window.showInformationMessage("TARS configuration cleared");
}

/**
 * Show config safely without exposing credentials
 */
function showConfig(context) {
    const config = context.globalState.get("tarsConfiguration");

    if (!config) {
        vscode.window.showInformationMessage("No TARS configuration found");
        return;
    }

    const isLocal = config.llmType === "local";
    const keyStatus = isLocal
        ? (config.localApiKey ? "******" : (config.apiKey ? "****** (unverified legacy key)" : "not set"))
        : ((config.openaiApiKey || config.apiKey) ? "******" : "not set");

    const configString = [
        `- LLM: ${config.llmName ?? "not set"}`,
        `- Type: ${config.llmType ?? "not set"}`,
        ...(config.endpointUrl ? [`- Endpoint: ${config.endpointUrl}`] : []),
        `- API Key: ${keyStatus}`
    ].join("\n");

    console.log(configString);
}

module.exports = {
    configureTars,
    flushConfiguration,
    showConfig,
    getSavedConfig,
    validateConfigurationInput,
    viewPanel
};