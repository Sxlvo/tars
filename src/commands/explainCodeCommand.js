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
const path = require("path")

/**
 * Analyzes the active code editor and generates contextual explanations for 
 * relevant code constructs using a language model agent, while adapting 
 * the explanations based on the user's mental state (Theory of Mind).
 * @param {vscode.ExtensionContext} context - The VSCode extension context used to access global state and user profile.
 * @returns {Promise<boolean>} A promise that resolves to true if explanations were generated, false otherwise.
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
	for (const construct of targets) {
		// qui stampa il construct name
		const documentation = await retrieve(construct.name)
		const contentString = documentation.map(doc => doc[0].pageContent).join('\n\n\n');
		console.log(`\n\n documentation = ${contentString}`)
		const normalizedEndpoint = endpointUrl ? endpointUrl.trim().replace(/\/+$/, "") : "default";
		const cacheKey = `${construct.sourceCode}${userMindString}|${resolvedLLMType}|${normalizedEndpoint}|${llmName}`;
		const cached = getCachedExplanation(cacheKey);
		let outputList;
		if (cached) {
			outputList = normalizeOutputStructure(cached);
		}
		else {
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
			const hasUsableEntries = outputList.length > 0 && outputList.every(
				item => item && typeof item.text === "string" && item.text.trim().length > 0
			);
			if (!hasUsableEntries) {
				vscode.window.showErrorMessage("TARS received an unusable response from the model.");
				return false;
			}
			storeExplanation(cacheKey, outputList);
		}


		// show decorations in editor
		for (const element of outputList) {
			elementIndex += 1;
			const matchText = element["text"];
			const rawText = document.getText(construct.range).replace(/\s+/g, ' ').trim();
			const matchClean = matchText.replace(/\s+/g, ' ').trim();

			if (rawText.includes(matchClean)) {
				// "No exp" is the response that the LLM gives if it has no a meaningful explanation for the input code.
				// in that case we must not show the explanation
				if (element["description"] === "No exp") {
					element["description"] = "   "
				}
				// The decorations returned by decorateExplanation are applied and stored in the shared extension state.
				// This enables toggling, clearing, or reapplying.
				extensionState.decorations.push(...decorateExplanation(editor, document, element, elementIndex, matchText));
				extensionState.decorationsVisible = true;
			}
			else {
				// Just for debug purpose
				vscode.window.showInformationMessage(
					`❌ No match found.\n` +
					`Element text: ${element["text"]}\n` +
					`Range: from line ${construct.range.start.line} to ${construct.range.end.line}\n` +
					`Text in document: ${document.getText(construct.range)}`
				);

				console.log(
					`--❌ No match found:
					• Element text    : ${element["text"]}
					• Range           : from line ${construct.range.start.line} to ${construct.range.end.line}
					• Text in document:
  					${document.getText(construct.range)}`
				);


			}
		}
	}

	return true;
}

module.exports = { explainCodeCommand };
