# 🧠 TARS — Intelligent Code Explanations for VS Code

**TARS** is a Visual Studio Code extension that provides developer-personalized, inline explanations of your code, powered by **LLM Agents** built with [LangGraph](https://www.langgraph.dev/).

It combines **Theory of Mind (Perspective Taking)**, optional **RAG documentation retrieval**, flexible **Cloud & Local OpenAI-compatible LLM backends**, and a **Local Usage Statistics Dashboard** so you can understand code using either OpenAI cloud models or local open-weight models running on your machine.

---

## ✨ Key Features

- ⚙️ **Contextual Code Explanations**
  Analyzes selected snippets or automatically extracts functions, classes, and methods to display non-intrusive inline explanations right next to your code.

- 🧠 **Theory of Mind + Perspective Taking**
  Adapts explanations to your experience level, role, goals, and preferred tone captured via an interactive profiling quiz.

- 🖥️ **Cloud & Local Open-Weight LLM Support (Ollama, LM Studio)**
  Centralized `LLMFactory` architecture supporting both **OpenAI Cloud** models (`gpt-4o`, `gpt-4.1`, `gpt-4.1-mini`, `gpt-4-turbo`, `gpt-3.5-turbo`) and **Local OpenAI-compatible servers** (such as **Ollama** and **LM Studio**) with isolated credentials and model-aware caching.

- 📊 **Local Usage Statistics Dashboard**
  Inspect the latest 50 `Explain Code` requests locally via **`TARS: Show Usage Dashboard`**: outcomes (`Completed`, `Partially Completed`, `Failed`), request durations and average completed duration, explanation cache hits, input/output token bar charts (distinguishing known counts, `0`, and missing `N/A` data), indicative API cost estimates for paid cloud models, persistent local storage, and one-click reset — without ever storing source code, explanations, prompts, or credentials.

---

## 🚀 Getting Started

### 0. Requirements

- **Visual Studio Code**: `^1.97.0`
- **Node.js**: `v20+` (for building or running tests from source)
- Either:
  - an **OpenAI API Key** (for cloud models), or
  - a running **OpenAI-compatible local LLM server** such as [Ollama](https://ollama.com/) (`http://localhost:11434/v1`) or [LM Studio](https://lmstudio.ai/) (`http://localhost:1234/v1`).

### 1. Install or Run from Source

#### Install from `.vsix`
Open the Command Palette (`Cmd+Shift+P` on macOS / `Ctrl+Shift+P` on Windows & Linux), run **`Extensions: Install from VSIX`**, and select [`misc/tars-0.0.2.vsix`](misc/tars-0.0.2.vsix).

#### Development & Build from Source
```bash
npm ci
npm run compile
```
Press `F5` in VS Code to launch the **Extension Development Host**.

---

### 2. Configure TARS

Open the **Command Palette** and run:

> ⚙️ **`Configure Tars`** (`tars.configure-tars`)

Choose your **Provider**:

1. **OpenAI (Cloud)**:
   - Select the OpenAI model (e.g. `gpt-4o`, `gpt-4.1`, `gpt-4.1-mini`).
   - Enter your **OpenAI API Key**.
2. **Local / OpenAI-compatible (Ollama, LM Studio)**:
   - **Endpoint URL**: e.g. `http://localhost:11434/v1` (Ollama) or `http://127.0.0.1:1234/v1` (LM Studio).
   - **Model Name**: exact model identifier served locally (e.g. `qwen2.5-coder:3b`, `qwen2.5-coder-3b-instruct-mlx`, `llama3.2`).
   - **Local API Key / Token (Optional)**: leave empty if your local runtime does not require authentication.

> 💡 Credentials for OpenAI and Local endpoints are stored separately in VS Code `globalState`, so switching providers never leaks your cloud key to a local endpoint.

---

### 3. Profile & Explain Code

1. Run **`Theory Of Mind Profiler`** (`tars.tom`) once to complete the 7-question developer profile.
2. Open any source file (optionally highlight a code block) and run **`Explain Code`** (`tars.explain-code`).
3. Open **`TARS: Show Usage Dashboard`** (`tars.show-usage-dashboard`) at any time to review local usage metrics, token charts, cache hits, and estimated cloud API costs, or click **Reset Statistics** to clear the stored history.

---

## 📋 Available Commands

| Command Title | Command ID | Description |
|---|---|---|
| `Explain Code` | `tars.explain-code` | Generates personalized inline explanations for the active editor or selection. |
| `Configure Tars` | `tars.configure-tars` | Opens the LLM configuration Webview (OpenAI Cloud or Local OpenAI-compatible). |
| `TARS: Show Usage Dashboard` | `tars.show-usage-dashboard` | Opens the local usage statistics dashboard (latest 50 requests, token charts, cost estimates, reset). |
| `Show Tars Config` | `tars.show-tars-config` | Logs the active provider/model configuration safely (API keys masked). |
| `Flush Tars Config` | `tars.flush-tars-config` | Clears the saved LLM configuration. |
| `Theory Of Mind Profiler` | `tars.tom` | Opens the Theory of Mind profiling questionnaire. |
| `Log User Mind` | `tars.logUserMind` | Logs the current Theory of Mind profile. |
| `Flush Tars State` | `tars.flush` | Resets the saved Theory of Mind profile. |
| `Toggle Decorations` | `tars.toggle-decorations` | Shows or hides inline code explanation decorations. |
| `Index Project` | `tars.index-project` | Indexes workspace PDF documentation for RAG retrieval. |
| `Index Retrieve` | `tars.retrieve` | Developer command that runs a fixed sample query against the documentation index. |
| `Flush DB` | `tars.flushDB` | Clears the local vector store. |
| `Tars Help` | `tars.help-command` | Displays quick usage help for TARS. |

---

## 🧪 Testing & Project Documentation

Run the automated lint, build, and test suites (`baseline`, `CR1`, `CR2`, `CR3` — 38 automated checks):

```bash
npm test
npm run compile
npm run package
```

Full software engineering documentation produced for the evolution of TARS is available under [`docs/`](docs/):

- **Reverse Engineering & UML Diagrams**: [`docs/reverse-engineering/`](docs/reverse-engineering/README.md)
- **Change Request Impact Analyses (CR1, CR2, CR3)**: [`docs/impact-analysis/`](docs/impact-analysis/)
- **Design Evolution (class and sequence diagrams after the changes)**: [`docs/design-evolution/`](docs/design-evolution/README.md)
- **Test Plan**: [`docs/testing/test-plan.md`](docs/testing/test-plan.md)
- **Before-Change, After-Change & Regression Test Reports**: [`docs/testing/`](docs/testing/)
- **Final Technical Report**: [`docs/final-report/report.md`](docs/final-report/report.md)

---

## 🏗️ Architecture Overview

- 🔍 **Code Construct Parser** (`src/utils/constructsRetriever.js`) — Extracts functions, classes, and methods via VS Code Symbol API and resolves imported constructs.
- 🏭 **Centralized LLM Factory** (`src/agent/llmFactory.js`) — Creates and configures `ChatOpenAI` clients for OpenAI Cloud and Local OpenAI-compatible servers, with scoped HTTP usage metadata capture.
- 🔄 **LangGraph Agent** (`src/agent/agent.js`) — Executes structured explanation planning (`plannerNode` $\rightarrow$ `syntaxCheck`) with local JSON fallback support.
- 🧠 **Theory of Mind Profiler** (`src/commands/tomCommand.js`) — Injects developer profile context into planning prompts.
- 📈 **Usage Tracker & Pricing Estimator** (`src/utils/usageTracker.js`, `src/utils/pricing.js`, `src/commands/usageDashboardCommand.js`) — Persists privacy-safe local metrics for the latest 50 requests and renders the Usage Dashboard Webview.
- 🎯 **Decorator & Model-Aware Cache** (`src/utils/extensionUtils.js`, `src/utils/cache.js`) — Caches validated explanations per `(code, profile, provider, endpoint, model)` and renders inline editor decorations.

---

## 📄 License

MIT © 2025 — Original extension created by [Leopoldo Todisco](https://github.com/leotodisco).
Maintained and evolved by **Salvatore Lepore** and **Salvador Davide Passarelli** (University of Salerno — *Ingegneria del Software: Tecniche Avanzate*).
