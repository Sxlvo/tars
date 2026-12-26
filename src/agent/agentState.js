const { Annotation } = require("@langchain/langgraph");

const agentState = Annotation.Root({
    document: Annotation(),
    inputCode: Annotation(),
    userProfile: Annotation(),
    importedConstructs: Annotation(),
    documentationContext: Annotation(),
    outputString: Annotation(),
    outputStructure: Annotation(),
    syntaxCheckMessage: Annotation(),
    critique: Annotation(),
    modelName: Annotation(),
    llmType: Annotation(),
    endpointUrl: Annotation(),
    maxAttempts: Annotation(),
    currentAttemptNumber: Annotation(),
    llmAPI: Annotation(),
    usageMetadata: Annotation(),
    usageCollector: Annotation()
});

class LLMType {
    static OPENAI = "OpenAIModel";
    static LOCAL = "LocalModel";
    static HUGGINGFACE = "HuggingFaceModel";
    static OLLAMA = "OllamaModel";
    static DEEPSEEK = "DeepSeek";
}


module.exports = { agentState, LLMType }