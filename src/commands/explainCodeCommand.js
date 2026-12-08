const { LLMType } = require("../agent/agentState.js")
const vscode = require('vscode');
const { agent } = require("../agent/agent");
const { findConstructs, extractImportedConstructs } = require("../utils/constructsRetriever")
const { getCachedExplanation, storeExplanation } = require("../utils/cache.js")
const {
	normalizeOutputStructure,
	decorateExplanation,
	extensionState
} = require('../utils/extensionUtils');
const { runTomQuiz } = require("./tomCommand.js")
const { configureTars, validateConfigurationInput } = require("./configureTarsCommand.js")
const { toggleDecorations } = require("./toggleDecorationsCommand.js")
const { retrieve } = require("../vectorDB/vectorRetriever")

function getMatchingExplanations(explanations, sourceCode) {
	const normalizeWhitespace = text => text.replace(/\s+/g, ' ').trim();
	const normalizedSource = normalizeWhitespace(sourceCode);
	return explanations.filter(element =>
		typeof element?.text === "string" && element.text.trim().length > 0
		&& typeof element.description === "string"
		&& normalizedSource.includes(normalizeWhitespace(element.text))
	);
}

/**
 * Analyzes the active code editor and generates contextual explanations for 
 * relevant code constructs using a language model agent, while adapting 
 * the explanations based on the user's mental state (Theory of Mind).
 * @param {vscode.ExtensionContext} context - The VSCode extension context used to access global state and user profile.
 * @returns {Promise<boolean>} A promise that resolves to true if all requested fragments were explained, false otherwise.
 */
async function explainCodeCommand(context) {
	const editor = vscode.window.activeTextEditor;
	if (!editor) {
		vscode.window.showErrorMessage("No active editor found. Open a file to explain code.");
		return false;
	}
	const document = editor.document;

	// Retrieve tars configuration (LLM Name and APIs)
	let config = context.globalState.get('tarsConfiguration');
	if (!config) {
		configureTars(context);
		vscode.window.showInformationMessage("TARS is not configured yet. Please save your configuration and run Explain Code again.");
		return false;
	}

	const resolvedLLMType = config.llmType === "local" ? LLMType.LOCAL : LLMType.OPENAI;
	let llmAPI = null;

	if (resolvedLLMType === LLMType.LOCAL) {
		if (config.localApiKey !== undefined) {
			llmAPI = config.localApiKey || null;
		} else if (config.apiKey) {
			const choice = await vscode.window.showWarningMessage(
				"This local TARS configuration contains a saved API key whose origin cannot be verified. Confirm whether to use it for the local endpoint or clear it.",
				{ modal: true },
				"Use as Local Key",
				"Clear Key",
				"Reconfigure TARS"
			);
			if (choice === "Use as Local Key") {
				llmAPI = config.apiKey;
				const updatedConfig = { ...config, localApiKey: config.apiKey };
				delete updatedConfig.apiKey;
				await context.globalState.update("tarsConfiguration", updatedConfig);
				config = updatedConfig;
			} else if (choice === "Clear Key") {
				llmAPI = null;
				const updatedConfig = { ...config, localApiKey: null };
				delete updatedConfig.apiKey;
				await context.globalState.update("tarsConfiguration", updatedConfig);
				config = updatedConfig;
			} else {
				if (choice === "Reconfigure TARS") {
					configureTars(context);
				}
				return false;
			}
		}
	} else {
		llmAPI = config.openaiApiKey ?? config.apiKey ?? null;
	}

	const validation = validateConfigurationInput({
		provider: resolvedLLMType === LLMType.LOCAL ? "local" : "openai",
		llmName: config.llmName,
		endpointUrl: config.endpointUrl,
		openaiApiKey: resolvedLLMType === LLMType.OPENAI ? llmAPI : null,
		localApiKey: resolvedLLMType === LLMType.LOCAL ? llmAPI : null
	});
	if (!validation.valid) {
		vscode.window.showErrorMessage(validation.error);
		return false;
	}

	const llmName = validation.llmName;
	const endpointUrl = resolvedLLMType === LLMType.LOCAL ? validation.endpointUrl : null;

	// Retrieve user profile (Theory Of Mind stuff)
	const userMind = context.globalState.get('userMind');
	if (!userMind) {
		runTomQuiz(context);
		vscode.window.showInformationMessage("Please complete the Theory Of Mind profile and run Explain Code again.");
		return false;
	}

	const agentInstance = agent.compile();
	// clean up the editor and the extensionState
	extensionState.decorations = []
	toggleDecorations(context)
	// builds the user mental state string
	const userMindString = `User profile:
		- experience: ${userMind["What is your programming experience level?"] || "N/A"}
		- role: ${userMind["What is your current role?"] || "N/A"}
		- purpose: ${userMind["Why are you using this extension?"] || "N/A"}
		- explanation style: ${userMind["How do you prefer to receive explanations?"] || "N/A"}
		- languages: ${userMind["Which languages do you mainly use?"] || "N/A"}
		- goal: ${userMind["What is your main goal with this extension?"] || "N/A"}
		- tone: ${userMind["What tone do you prefer from the assistant?"] || "N/A"}
		`.trim();

	const selection = editor.selection;
	const hasSelection = selection && !selection.isEmpty;
	const constructs = await findConstructs(document); // use vsCode parser
	let targets;

	// consider only the highlighted code if any
	// otherwise consider the entire file/constructs found
	if (hasSelection) {
		targets = [{
			name: document.getText(selection),
			sourceCode: document.getText(selection),
			range: selection,
		}];
	} else {
		const isConstructBased = constructs.some(c =>
			c.type === "Method" || c.type === "Function" || c.type === "Class"
		);

		targets = isConstructBased ? constructs : [{
			sourceCode: document.getText(),
			range: new vscode.Range(0, 0, document.lineCount, 0)
		}];
	}

	// find functions/classes/methods from other files that are imported in the current file
	const importedConstructs = await extractImportedConstructs(document)

	// invoke agent for each construct found
	vscode.window.showInformationMessage("Starting Agent...")
	let elementIndex = 0;
	let completed = true;
	for (const construct of targets) {
		// qui stampa il construct name
		const documentation = await retrieve(construct.name)
		const contentString = documentation.map(doc => doc[0].pageContent).join('\n\n\n');
		console.log(`\n\n documentation = ${contentString}`)
		const normalizedEndpoint = endpointUrl ? endpointUrl.trim().replace(/\/+$/, "") : "default";
		const cacheKey = `${construct.sourceCode}${userMindString}|${resolvedLLMType}|${normalizedEndpoint}|${llmName}`;
		const cached = normalizeOutputStructure(getCachedExplanation(cacheKey));
		const cacheHit = cached.length > 0
			&& getMatchingExplanations(cached, document.getText(construct.range)).length === cached.length;
		let outputList = cached;
		if (!cacheHit) {
			let agentResponse;
			try {
				agentResponse = await agentInstance.invoke({
					modelName: llmName,
					inputCode: construct.sourceCode,
					llmType: resolvedLLMType,
					endpointUrl: endpointUrl,
					maxAttempts: 3,
					userProfile: userMindString,
					llmAPI: llmAPI,
					importedConstructs: importedConstructs,
					documentationContext: contentString
				});
			} catch (error) {
				console.error("Error during agent invocation:", error);
				vscode.window.showErrorMessage(`TARS failed to generate explanation: ${error.message || error}`);
				return false;
			}
			if (!agentResponse || !agentResponse["outputStructure"]) {
				vscode.window.showErrorMessage("TARS received an empty response from the model.");
				return false;
			}
			outputList = normalizeOutputStructure(agentResponse["outputStructure"]);
		}

		const matching = cacheHit ? outputList : getMatchingExplanations(outputList, document.getText(construct.range));
		if (matching.length === 0) {
			vscode.window.showErrorMessage("TARS received an unusable response: no explanation matches the code.");
			completed = false;
			continue;
		}
		if (matching.length !== outputList.length) {
			vscode.window.showWarningMessage("TARS could only match part of the model's response to the code.");
			completed = false;
		} else if (!cacheHit) {
			storeExplanation(cacheKey, matching);
		}

		for (const element of matching) {
			elementIndex += 1;
			// A model can mark trivial code as having no visible explanation.
			const explanation = element.description === "No exp" ? { ...element, description: "   " } : element;
			extensionState.decorations.push(...decorateExplanation(editor, document, explanation, elementIndex, element.text));
			extensionState.decorationsVisible = true;
		}
	}

	return completed;
}

module.exports = { explainCodeCommand };
