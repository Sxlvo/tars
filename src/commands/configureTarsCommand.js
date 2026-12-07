const vscode = require('vscode');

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
                const answers = message.value.answers;
                const provider = answers.find(x => x.question === "Provider")?.answer || "openai";
                const llmName = answers.find(x => x.question === "LLM")?.answer?.trim() || null;
                const apiKey = answers.find(x => x.question === "OpenAI API Key")?.answer?.trim() || null;
                const endpointUrl = answers.find(x => x.question === "Endpoint URL")?.answer?.trim() || null;

                const config = provider === "local"
                    ? {
                        llmName,
                        llmType: "local",
                        endpointUrl,
                        apiKey
                    }
                    : {
                        llmName,
                        llmType: "openai",
                        apiKey
                    };

                await context.globalState.update("tarsConfiguration", config);

                vscode.window.showInformationMessage("Configuration saved!");
            }
        },
        undefined,
        context.subscriptions
    );
}

function viewPanel(existingConfig = null) {
    const initialProvider = existingConfig?.llmType === "local" ? "local" : "openai";
    const initialModel = existingConfig?.llmName || "";
    const initialEndpoint = existingConfig?.endpointUrl || "http://localhost:11434/v1";
    const initialApiKey = existingConfig?.apiKey || "";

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
                    <option value="gpt-4o" ${initialModel === "gpt-4o" ? "selected" : ""}>GPT-4o</option>
                    <option value="gpt-4.1" ${initialModel === "gpt-4.1" ? "selected" : ""}>GPT-4.1</option>
                    <option value="gpt-4.1-mini" ${initialModel === "gpt-4.1-mini" ? "selected" : ""}>GPT-4.1 Mini</option>
                    <option value="gpt-4-turbo" ${initialModel === "gpt-4-turbo" ? "selected" : ""}>GPT-4 Turbo</option>
                    <option value="gpt-3.5-turbo" ${initialModel === "gpt-3.5-turbo" ? "selected" : ""}>GPT-3.5 Turbo</option>
                </select>
                <div class="description">
                    Select the OpenAI model to use inside TARS.
                </div>
            </div>

            <div id="localFields" class="${initialProvider === "local" ? "" : "hidden"}">
                <label for="endpointUrl">Endpoint URL</label>
                <input type="text" id="endpointUrl" value="${initialEndpoint.replace(/"/g, "&quot;")}" placeholder="http://localhost:11434/v1">
                <div class="description">
                    OpenAI-compatible base URL (e.g. Ollama: http://localhost:11434/v1, LM Studio: http://localhost:1234/v1).
                </div>

                <label for="localModelName">Model Name</label>
                <input type="text" id="localModelName" value="${initialProvider === "local" ? initialModel.replace(/"/g, "&quot;") : ""}" placeholder="e.g. llama3.2, qwen2.5-coder:7b">
                <div class="description">
                    Enter the exact model identifier served by your local runtime.
                </div>
            </div>

            <label for="apiKey" id="apiKeyLabel">${initialProvider === "local" ? "API Key (Optional)" : "OpenAI API Key"}</label>
            <input type="password" id="apiKey" value="${initialApiKey.replace(/"/g, "&quot;")}" placeholder="sk-...">
            <div class="description" id="apiKeyDesc">
                ${initialProvider === "local"
                    ? "Optional for local servers. Leave empty if no authentication is required."
                    : "Your API key will be stored inside VSCode global state."}
            </div>

            <button onclick="submitConfig()">Save configuration</button>
        </div>

        <script>
            const vscode = acquireVsCodeApi();

            function toggleProviderFields() {
                const provider = document.getElementById("provider").value;
                const openaiFields = document.getElementById("openaiFields");
                const localFields = document.getElementById("localFields");
                const apiKeyLabel = document.getElementById("apiKeyLabel");
                const apiKeyDesc = document.getElementById("apiKeyDesc");

                if (provider === "local") {
                    openaiFields.classList.add("hidden");
                    localFields.classList.remove("hidden");
                    apiKeyLabel.textContent = "API Key (Optional)";
                    apiKeyDesc.textContent = "Optional for local servers. Leave empty if no authentication is required.";
                } else {
                    openaiFields.classList.remove("hidden");
                    localFields.classList.add("hidden");
                    apiKeyLabel.textContent = "OpenAI API Key";
                    apiKeyDesc.textContent = "Your API key will be stored inside VSCode global state.";
                }
            }

            function submitConfig() {
                const provider = document.getElementById("provider").value;
                const apiKey = document.getElementById("apiKey").value;

                if (provider === "local") {
                    const endpointUrl = document.getElementById("endpointUrl").value.trim();
                    const localModelName = document.getElementById("localModelName").value.trim();

                    if (!endpointUrl) {
                        alert("Please insert the local Endpoint URL.");
                        return;
                    }
                    if (!localModelName) {
                        alert("Please insert the local Model Name.");
                        return;
                    }

                    vscode.postMessage({
                        type: "modelConfig",
                        value: {
                            answers: [
                                { question: "Provider", answer: "local" },
                                { question: "Endpoint URL", answer: endpointUrl },
                                { question: "LLM", answer: localModelName },
                                { question: "OpenAI API Key", answer: apiKey }
                            ]
                        }
                    });
                    return;
                }

                const llmName = document.getElementById("llmName").value;
                if (!apiKey || apiKey.trim() === "") {
                    alert("Please insert your OpenAI API Key.");
                    return;
                }

                vscode.postMessage({
                    type: "modelConfig",
                    value: {
                        answers: [
                            { question: "Provider", answer: "openai" },
                            { question: "LLM", answer: llmName },
                            { question: "OpenAI API Key", answer: apiKey }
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
 * Show config safely
 */
function showConfig(context) {
    const config = context.globalState.get("tarsConfiguration");

    if (!config) {
        vscode.window.showInformationMessage("No TARS configuration found");
        return;
    }

    const configString = [
        `- LLM: ${config.llmName ?? "not set"}`,
        `- Type: ${config.llmType ?? "not set"}`,
        ...(config.endpointUrl ? [`- Endpoint: ${config.endpointUrl}`] : []),
        `- API Key: ${config.apiKey ? "******" : "not set"}`
    ].join("\n");

    console.log(configString);
}

module.exports = {
    configureTars,
    flushConfiguration,
    showConfig,
    getSavedConfig
};