const vscode = require("vscode");
const {
    getUsageHistory,
    clearUsageHistory,
    summarizeUsageHistory
} = require("../utils/usageTracker.js");

let activeDashboardPanel = null;

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function formatDuration(ms) {
    if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) {
        return "N/A";
    }
    if (ms < 1000) {
        return `${Math.round(ms)} ms`;
    }
    return `${(ms / 1000).toFixed(2)} s (${Math.round(ms)} ms)`;
}

function formatUsd(amount) {
    if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0) {
        return "N/A";
    }
    if (amount === 0) {
        return "$0.000000";
    }
    if (amount < 0.01) {
        return `$${amount.toFixed(6)}`;
    }
    return `$${amount.toFixed(4)}`;
}

function formatTimestamp(isoString) {
    if (!isoString) {
        return "N/A";
    }
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) {
        return escapeHtml(isoString);
    }
    return escapeHtml(date.toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC"));
}

function formatRecordCost(record) {
    if (record.provider === "local" || record.costStatus === "not_applicable") {
        return `<span class="muted" title="Local model: no cloud API billing">Not applicable (Local)</span>`;
    }
    if (record.costStatus === "unavailable" || record.estimatedCostUsd === null || record.estimatedCostUsd === undefined) {
        return `<span class="badge badge-na" title="Missing token counts or model tariff">Unavailable</span>`;
    }
    const amountText = formatUsd(record.estimatedCostUsd);
    const tariffNote = record.tariff
        ? `${record.tariff.displayName}: $${record.tariff.inputPer1M}/1M in, $${record.tariff.outputPer1M}/1M out${record.tariff.cachedInputPer1M !== null ? `, $${record.tariff.cachedInputPer1M}/1M cached` : ""}`
        : "No LLM call (cached)";
    const partialBadge = record.costPartial || record.costStatus === "partial"
        ? ` <span class="badge badge-partial" title="Some LLM calls in this request did not report token usage">partial</span>`
        : "";
    return `<span title="${escapeHtml(tariffNote)}">${escapeHtml(amountText)}</span>${partialBadge}`;
}

function formatSummaryTotalCost(costSummary) {
    if (!costSummary || costSummary.status === "not_applicable") {
        return {
            primary: "Not applicable",
            subtitle: "No paid cloud model requests recorded"
        };
    }
    if (costSummary.status === "unavailable" || costSummary.totalUsd === null) {
        return {
            primary: "Unavailable",
            subtitle: `Missing token counts or tariff (${costSummary.paidRequestsCount} cloud request${costSummary.paidRequestsCount === 1 ? "" : "s"})`
        };
    }
    const formatted = formatUsd(costSummary.totalUsd);
    if (costSummary.partial || costSummary.status === "partial") {
        return {
            primary: `${formatted} (Partial)`,
            subtitle: `Computed on ${costSummary.pricedRequestsCount}/${costSummary.paidRequestsCount} paid requests with available data`
        };
    }
    return {
        primary: formatted,
        subtitle: `Estimated across ${costSummary.pricedRequestsCount} paid cloud request${costSummary.pricedRequestsCount === 1 ? "" : "s"}`
    };
}

function formatTokenCell(tokens, complete) {
    if (tokens === null || tokens === undefined) {
        return `<span class="badge badge-na" title="Token count not reported by model">N/A</span>`;
    }
    const partialTag = complete === false
        ? ` <span class="badge badge-partial" title="Incomplete token count across calls">partial</span>`
        : "";
    return `${escapeHtml(tokens.toLocaleString("en-US"))}${partialTag}`;
}

function renderTokenChart(records, fieldName, chartTitle, barClass) {
    if (!records || records.length === 0) {
        return `
        <div class="chart-card">
            <h3>${escapeHtml(chartTitle)}</h3>
            <p class="empty-note">No requests recorded yet.</p>
        </div>`;
    }

    // Chronological order (oldest -> newest) for intuitive left-to-right reading
    const chronological = [...records].reverse();
    const numericValues = chronological
        .map(r => (typeof r[fieldName] === "number" && Number.isFinite(r[fieldName]) && r[fieldName] >= 0 ? r[fieldName] : null))
        .filter(v => v !== null);
    const maxTokens = numericValues.length > 0 ? Math.max(...numericValues, 1) : 1;

    const barsHtml = chronological.map((rec, idx) => {
        const reqNumber = idx + 1;
        const val = rec[fieldName];
        const isMissing = val === null || val === undefined || typeof val !== "number";
        const isZero = !isMissing && val === 0;
        const isPartial = !isMissing && rec.tokensComplete === false;

        if (isMissing) {
            return `
            <div class="bar-slot missing-slot" data-token-state="missing" title="#${reqNumber} (${escapeHtml(rec.modelName)}): N/A — token count not reported">
                <div class="bar-missing-indicator">N/A</div>
                <span class="bar-label">#${reqNumber}</span>
            </div>`;
        }

        if (isZero) {
            return `
            <div class="bar-slot zero-slot" data-token-state="zero" title="#${reqNumber} (${escapeHtml(rec.modelName)}): 0 tokens">
                <div class="bar-value-top">0</div>
                <div class="bar-zero-line ${barClass}"></div>
                <span class="bar-label">#${reqNumber}</span>
            </div>`;
        }

        const heightPct = Math.max(6, Math.round((val / maxTokens) * 100));
        const partialSuffix = isPartial ? " (partial)" : "";
        return `
        <div class="bar-slot value-slot" data-token-state="${isPartial ? "partial" : "known"}" title="#${reqNumber} (${escapeHtml(rec.modelName)}): ${val} tokens${partialSuffix}">
            <div class="bar-value-top">${val}</div>
            <div class="bar-fill ${barClass}${isPartial ? " bar-partial" : ""}" style="height: ${heightPct}%;"></div>
            <span class="bar-label">#${reqNumber}</span>
        </div>`;
    }).join("");

    return `
    <div class="chart-card">
        <div class="chart-header">
            <h3>${escapeHtml(chartTitle)}</h3>
            <div class="chart-legend">
                <span><i class="legend-box ${barClass}"></i> Tokens</span>
                <span><i class="legend-box legend-zero"></i> 0 tokens</span>
                <span><i class="legend-box legend-missing"></i> Missing (N/A)</span>
            </div>
        </div>
        <div class="chart-area">
            ${barsHtml}
        </div>
    </div>`;
}

function renderTariffsSection(tariffsUsed) {
    if (!Array.isArray(tariffsUsed) || tariffsUsed.length === 0) {
        return `<p class="tariff-disclaimer">
            Cost estimates apply only to paid cloud models when token counts and model tariffs are available. Estimates are indicative and not certified provider billing invoices.
        </p>`;
    }

    const items = tariffsUsed.map(t => {
        const cachedPart = typeof t.cachedInputPer1M === "number"
            ? `, cached input $${t.cachedInputPer1M}/1M`
            : "";
        return `<li><strong>${escapeHtml(t.displayName)}</strong> (<code>${escapeHtml(t.tariffId)}</code>): input $${t.inputPer1M}/1M${cachedPart}, output $${t.outputPer1M}/1M ${escapeHtml(t.currency)} — <em>${escapeHtml(t.source)}, as of ${escapeHtml(t.asOf)}</em></li>`;
    }).join("");

    return `
    <div class="tariffs-box">
        <h4>Applied Pricing Tariffs (Estimates Only)</h4>
        <ul>${items}</ul>
        <p class="tariff-disclaimer">
            Costs are local estimates computed from model token counts and the tariffs above, not certified billing amounts charged by the provider.
        </p>
    </div>`;
}

function renderUsageDashboardHtml(records = []) {
    const summary = summarizeUsageHistory(records);
    const totalCostDisplay = formatSummaryTotalCost(summary.cost);

    const avgDurationText = summary.averageCompletedDurationMs !== null
        ? formatDuration(summary.averageCompletedDurationMs)
        : "N/A (no completed requests)";

    const inputTotalText = summary.inputTokens.total !== null
        ? `${summary.inputTokens.total.toLocaleString("en-US")}${summary.inputTokens.partial ? " (Partial)" : ""}`
        : "N/A";

    const outputTotalText = summary.outputTokens.total !== null
        ? `${summary.outputTokens.total.toLocaleString("en-US")}${summary.outputTokens.partial ? " (Partial)" : ""}`
        : "N/A";

    const modelSummaryEntries = Object.entries(summary.modelCounts);
    const modelsBreakdownHtml = modelSummaryEntries.length > 0
        ? modelSummaryEntries
            .map(([label, count]) => `<span class="chip">${escapeHtml(label)}: <strong>${count}</strong></span>`)
            .join(" ")
        : `<span class="muted">No requests recorded</span>`;

    const statusBadge = (status) => {
        if (status === "completed") {
            return `<span class="badge badge-ok">Completed</span>`;
        }
        if (status === "partial") {
            return `<span class="badge badge-partial">Partially Completed</span>`;
        }
        return `<span class="badge badge-fail">Failed</span>`;
    };

    const tableRowsHtml = records.length > 0
        ? records.map((rec, index) => {
            const providerTag = rec.provider === "local"
                ? "Local"
                : rec.provider === "openai"
                    ? "OpenAI"
                    : "Unknown";
            const cachedNote = `${rec.cachedFragments ?? 0} / ${rec.fragmentsTotal ?? 0}`;
            return `
            <tr>
                <td>${records.length - index}</td>
                <td>${formatTimestamp(rec.timestamp)}</td>
                <td>${statusBadge(rec.status)}</td>
                <td>${escapeHtml(formatDuration(rec.durationMs))}</td>
                <td><strong>${escapeHtml(rec.modelName)}</strong> <span class="muted">(${providerTag})</span></td>
                <td>${escapeHtml(cachedNote)}</td>
                <td>${escapeHtml(String(rec.llmCalls ?? 0))}</td>
                <td>${formatTokenCell(rec.inputTokens, rec.tokensComplete)}</td>
                <td>${formatTokenCell(rec.outputTokens, rec.tokensComplete)}</td>
                <td>${formatRecordCost(rec)}</td>
            </tr>`;
        }).join("")
        : `<tr><td colspan="10" class="empty-table">No Explain Code requests recorded. Run <strong>Explain Code</strong> on an active editor to populate statistics.</td></tr>`;

    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>TARS Usage Dashboard</title>
    <style>
        body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            padding: 20px 24px;
            background-color: #1e1e1e;
            color: #e6e6e6;
            line-height: 1.45;
        }
        .header-bar {
            display: flex;
            justify-content: space-between;
            align-items: center;
            flex-wrap: wrap;
            gap: 12px;
            border-bottom: 1px solid #333;
            padding-bottom: 14px;
            margin-bottom: 20px;
        }
        h1 {
            margin: 0;
            font-size: 22px;
            color: #4fc3f7;
        }
        .subtitle {
            font-size: 12px;
            color: #aaaaaa;
            margin-top: 4px;
        }
        .actions {
            display: flex;
            gap: 10px;
        }
        button {
            padding: 8px 14px;
            border-radius: 6px;
            border: 1px solid #444;
            cursor: pointer;
            font-size: 13px;
            font-weight: 600;
        }
        .btn-refresh {
            background-color: #2d2d2d;
            color: #ffffff;
        }
        .btn-refresh:hover {
            background-color: #3c3c3c;
        }
        .btn-reset {
            background-color: #7a2020;
            border-color: #a33333;
            color: #ffffff;
        }
        .btn-reset:hover {
            background-color: #962828;
        }
        .cards-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
            gap: 14px;
            margin-bottom: 18px;
        }
        .card {
            background-color: #252526;
            border: 1px solid #383838;
            border-radius: 8px;
            padding: 14px 16px;
        }
        .card-label {
            font-size: 12px;
            text-transform: uppercase;
            letter-spacing: 0.04em;
            color: #9e9e9e;
        }
        .card-value {
            font-size: 20px;
            font-weight: 700;
            margin-top: 6px;
            color: #ffffff;
        }
        .card-sub {
            font-size: 12px;
            color: #b0b0b0;
            margin-top: 4px;
        }
        .models-bar {
            background-color: #252526;
            border: 1px solid #383838;
            border-radius: 8px;
            padding: 12px 16px;
            margin-bottom: 20px;
            font-size: 13px;
        }
        .chip {
            display: inline-block;
            background-color: #333842;
            border: 1px solid #495162;
            border-radius: 14px;
            padding: 3px 10px;
            margin: 3px 4px 3px 0;
            font-size: 12px;
        }
        .charts-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
            gap: 16px;
            margin-bottom: 22px;
        }
        .chart-card {
            background-color: #252526;
            border: 1px solid #383838;
            border-radius: 8px;
            padding: 14px 16px;
        }
        .chart-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            flex-wrap: wrap;
            gap: 8px;
            margin-bottom: 12px;
        }
        .chart-card h3 {
            margin: 0;
            font-size: 14px;
            color: #dcdcdc;
        }
        .chart-legend {
            display: flex;
            gap: 10px;
            font-size: 11px;
            color: #b0b0b0;
        }
        .legend-box {
            display: inline-block;
            width: 10px;
            height: 10px;
            border-radius: 2px;
            vertical-align: middle;
            margin-right: 3px;
        }
        .legend-zero {
            background-color: transparent;
            border-bottom: 2px solid #90caf9;
        }
        .legend-missing {
            border: 1px dashed #777;
        }
        .chart-area {
            display: flex;
            align-items: flex-end;
            gap: 6px;
            height: 150px;
            padding: 18px 6px 22px 6px;
            border-bottom: 1px solid #3c3c3c;
            overflow-x: auto;
        }
        .bar-slot {
            flex: 1 0 22px;
            max-width: 38px;
            height: 100%;
            display: flex;
            flex-direction: column;
            justify-content: flex-end;
            align-items: center;
            position: relative;
        }
        .bar-value-top {
            font-size: 10px;
            color: #bdbdbd;
            margin-bottom: 3px;
        }
        .bar-fill {
            width: 100%;
            border-radius: 3px 3px 0 0;
            min-height: 6px;
        }
        .bar-input {
            background-color: #4fc3f7;
        }
        .bar-output {
            background-color: #81c784;
        }
        .bar-partial {
            opacity: 0.75;
            border: 1px dashed #ffb74d;
        }
        .bar-zero-line {
            width: 100%;
            height: 3px;
            border-radius: 2px;
        }
        .bar-missing-indicator {
            width: 100%;
            height: 36px;
            border: 1px dashed #6e6e6e;
            border-radius: 3px;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 9px;
            color: #9e9e9e;
            background: repeating-linear-gradient(
                45deg,
                rgba(255, 255, 255, 0.02),
                rgba(255, 255, 255, 0.02) 4px,
                rgba(255, 255, 255, 0.06) 4px,
                rgba(255, 255, 255, 0.06) 8px
            );
        }
        .bar-label {
            font-size: 10px;
            color: #8e8e8e;
            margin-top: 4px;
        }
        .table-wrapper {
            background-color: #252526;
            border: 1px solid #383838;
            border-radius: 8px;
            overflow-x: auto;
            margin-bottom: 18px;
        }
        table {
            width: 100%;
            border-collapse: collapse;
            font-size: 12.5px;
        }
        th, td {
            padding: 10px 12px;
            text-align: left;
            border-bottom: 1px solid #333;
        }
        th {
            background-color: #2d2d30;
            color: #cccccc;
            font-weight: 600;
            white-space: nowrap;
        }
        tr:hover td {
            background-color: #2a2d2e;
        }
        .badge {
            display: inline-block;
            padding: 2px 8px;
            border-radius: 10px;
            font-size: 11px;
            font-weight: 600;
        }
        .badge-ok {
            background-color: #1e4620;
            color: #a5d6a7;
        }
        .badge-partial {
            background-color: #4d3b14;
            color: #ffe082;
        }
        .badge-fail {
            background-color: #5a1d1d;
            color: #ef9a9a;
        }
        .badge-na {
            background-color: #383838;
            color: #bdbdbd;
        }
        .muted {
            color: #9a9a9a;
        }
        .empty-table, .empty-note {
            text-align: center;
            padding: 24px;
            color: #9e9e9e;
        }
        .tariffs-box {
            background-color: #252526;
            border: 1px solid #383838;
            border-radius: 8px;
            padding: 12px 16px;
            font-size: 12px;
            color: #cccccc;
        }
        .tariffs-box h4 {
            margin: 0 0 8px 0;
            color: #4fc3f7;
            font-size: 13px;
        }
        .tariffs-box ul {
            margin: 0 0 8px 18px;
            padding: 0;
        }
        .tariff-disclaimer {
            font-size: 11.5px;
            color: #9e9e9e;
            margin: 6px 0 0 0;
        }
    </style>
</head>
<body>
    <div class="header-bar">
        <div>
            <h1>TARS Usage Dashboard</h1>
            <div class="subtitle">Local statistics for the latest ${summary.maxStoredRequests} Explain Code requests (no source code, prompts, explanations, or credentials stored)</div>
        </div>
        <div class="actions">
            <button class="btn-refresh" onclick="refreshStats()">Refresh</button>
            <button class="btn-reset" onclick="resetStats()">Reset Statistics</button>
        </div>
    </div>

    <div class="cards-grid">
        <div class="card">
            <div class="card-label">Retained Requests</div>
            <div class="card-value">${summary.totalRequests} / ${summary.maxStoredRequests}</div>
            <div class="card-sub">Completed: ${summary.completedCount} · Partial: ${summary.partialCount} · Failed: ${summary.failedCount}</div>
        </div>
        <div class="card">
            <div class="card-label">Avg Duration (Completed)</div>
            <div class="card-value">${escapeHtml(avgDurationText)}</div>
            <div class="card-sub">Computed over ${summary.completedCount} completed request${summary.completedCount === 1 ? "" : "s"}</div>
        </div>
        <div class="card">
            <div class="card-label">Cache &amp; LLM Calls</div>
            <div class="card-value">${summary.totalCachedFragments} cached</div>
            <div class="card-sub">${summary.totalFragments} total fragments · ${summary.totalLlmCalls} LLM calls</div>
        </div>
        <div class="card">
            <div class="card-label">Tokens (In / Out)</div>
            <div class="card-value">${escapeHtml(inputTotalText)} / ${escapeHtml(outputTotalText)}</div>
            <div class="card-sub">Known on ${summary.inputTokens.knownRequests}/${summary.totalRequests} in · ${summary.outputTokens.knownRequests}/${summary.totalRequests} out</div>
        </div>
        <div class="card">
            <div class="card-label">Estimated API Cost</div>
            <div class="card-value">${escapeHtml(totalCostDisplay.primary)}</div>
            <div class="card-sub">${escapeHtml(totalCostDisplay.subtitle)}</div>
        </div>
    </div>

    <div class="models-bar">
        <strong>Configured Models Used:</strong> ${modelsBreakdownHtml}
    </div>

    <div class="charts-grid">
        ${renderTokenChart(records, "inputTokens", "Input Tokens (Retained Requests)", "bar-input")}
        ${renderTokenChart(records, "outputTokens", "Output Tokens (Retained Requests)", "bar-output")}
    </div>

    <div class="table-wrapper">
        <table>
            <thead>
                <tr>
                    <th>#</th>
                    <th>Timestamp</th>
                    <th>Outcome</th>
                    <th>Duration</th>
                    <th>Configured Model</th>
                    <th>Cached Fragments</th>
                    <th>LLM Calls</th>
                    <th>Input Tokens</th>
                    <th>Output Tokens</th>
                    <th>Estimated Cost</th>
                </tr>
            </thead>
            <tbody>
                ${tableRowsHtml}
            </tbody>
        </table>
    </div>

    ${renderTariffsSection(summary.cost.tariffsUsed)}

    <script>
        const vscode = acquireVsCodeApi();

        function refreshStats() {
            vscode.postMessage({ type: "refreshUsageStats" });
        }

        function resetStats() {
            vscode.postMessage({ type: "clearUsageStats" });
        }
    </script>
</body>
</html>`;
}

/**
 * Opens or refreshes the local TARS Usage Dashboard webview.
 * Refreshes automatically on every open and when statistics are cleared.
 *
 * @param {import('vscode').ExtensionContext} context
 */
function showUsageDashboardCommand(context) {
    if (activeDashboardPanel) {
        activeDashboardPanel.webview.html = renderUsageDashboardHtml(getUsageHistory(context));
        if (typeof activeDashboardPanel.reveal === "function") {
            activeDashboardPanel.reveal(vscode.ViewColumn.One);
        }
        return activeDashboardPanel;
    }

    const panel = vscode.window.createWebviewPanel(
        "tarsUsageDashboard",
        "TARS Usage Dashboard",
        vscode.ViewColumn.One,
        { enableScripts: true }
    );

    activeDashboardPanel = panel;
    panel.webview.html = renderUsageDashboardHtml(getUsageHistory(context));

    if (typeof panel.onDidDispose === "function") {
        panel.onDidDispose(
            () => {
                if (activeDashboardPanel === panel) {
                    activeDashboardPanel = null;
                }
            },
            undefined,
            context?.subscriptions
        );
    }

    panel.webview.onDidReceiveMessage(
        async (message) => {
            if (!message || typeof message !== "object") {
                return;
            }
            if (message.type === "clearUsageStats") {
                await clearUsageHistory(context);
                panel.webview.html = renderUsageDashboardHtml(getUsageHistory(context));
                vscode.window.showInformationMessage("TARS usage statistics cleared.");
            } else if (message.type === "refreshUsageStats") {
                panel.webview.html = renderUsageDashboardHtml(getUsageHistory(context));
            }
        },
        undefined,
        context?.subscriptions
    );

    return panel;
}

function resetActiveDashboardPanelForTests() {
    activeDashboardPanel = null;
}

module.exports = {
    showUsageDashboardCommand,
    renderUsageDashboardHtml,
    resetActiveDashboardPanelForTests
};
