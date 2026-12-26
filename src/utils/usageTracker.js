const crypto = require("crypto");
const { estimateRequestCost, PRICING_CURRENCY } = require("./pricing");

const USAGE_STORAGE_KEY = "tarsUsageHistory";
const MAX_STORED_REQUESTS = 50;

// Allowed top-level keys to guarantee no source code, explanations, prompts, or credentials are persisted
const ALLOWED_RECORD_KEYS = Object.freeze([
    "id",
    "timestamp",
    "durationMs",
    "status",
    "provider",
    "modelName",
    "fragmentsTotal",
    "fragmentsExplained",
    "cachedFragments",
    "llmCalls",
    "inputTokens",
    "outputTokens",
    "cachedInputTokens",
    "tokensComplete",
    "estimatedCostUsd",
    "costStatus",
    "costPartial",
    "currency",
    "tariff"
]);

const VALID_STATUSES = new Set(["completed", "partial", "failed"]);
const VALID_PROVIDERS = new Set(["openai", "local", "unknown"]);

// Serialize globalState mutations per storage object so concurrent/rapid operations never overwrite or resurrect cleared entries
const operationQueues = new WeakMap();
const clearGenerations = new WeakMap();

function getGeneration(globalState) {
    return clearGenerations.get(globalState) || 0;
}

function enqueueStorageOp(globalState, task) {
    const previous = operationQueues.get(globalState) || Promise.resolve();
    const next = previous.then(task, task);
    operationQueues.set(globalState, next.catch(() => {}));
    return next;
}

function isNonNegativeNumber(val) {
    return typeof val === "number" && Number.isFinite(val) && val >= 0;
}

function normalizeNullableTokenCount(val) {
    if (val === null || val === undefined) {
        return null;
    }
    if (typeof val === "number" && Number.isFinite(val) && val >= 0) {
        return Math.round(val);
    }
    return null;
}

/**
 * Extracts normalized token usage from either raw OpenAI-compatible HTTP `usage`
 * or LangChain `AIMessage.usage_metadata`. Preserves explicit `0` distinct from `null`.
 *
 * @param {object|null|undefined} rawUsage - Raw HTTP usage (`prompt_tokens`, `completion_tokens`, ...)
 * @param {object|null|undefined} lcUsageMetadata - LangChain usage_metadata (`input_tokens`, `output_tokens`, ...)
 * @returns {{ inputTokens: number|null, outputTokens: number|null, cachedInputTokens: number|null, totalTokens: number|null }}
 */
function normalizeInvocationUsage(rawUsage, lcUsageMetadata) {
    let inputTokens = null;
    let outputTokens = null;
    let cachedInputTokens = null;
    let totalTokens = null;

    if (rawUsage && typeof rawUsage === "object") {
        if (isNonNegativeNumber(rawUsage.prompt_tokens)) {
            inputTokens = Math.round(rawUsage.prompt_tokens);
        } else if (isNonNegativeNumber(rawUsage.input_tokens)) {
            inputTokens = Math.round(rawUsage.input_tokens);
        }

        if (isNonNegativeNumber(rawUsage.completion_tokens)) {
            outputTokens = Math.round(rawUsage.completion_tokens);
        } else if (isNonNegativeNumber(rawUsage.output_tokens)) {
            outputTokens = Math.round(rawUsage.output_tokens);
        }

        if (isNonNegativeNumber(rawUsage.total_tokens)) {
            totalTokens = Math.round(rawUsage.total_tokens);
        }

        const rawCached = rawUsage.prompt_tokens_details?.cached_tokens
            ?? rawUsage.input_token_details?.cache_read;
        if (isNonNegativeNumber(rawCached)) {
            cachedInputTokens = Math.round(rawCached);
        }
    }

    if (lcUsageMetadata && typeof lcUsageMetadata === "object") {
        if (inputTokens === null && isNonNegativeNumber(lcUsageMetadata.input_tokens)) {
            inputTokens = Math.round(lcUsageMetadata.input_tokens);
        }
        if (outputTokens === null && isNonNegativeNumber(lcUsageMetadata.output_tokens)) {
            outputTokens = Math.round(lcUsageMetadata.output_tokens);
        }
        if (totalTokens === null && isNonNegativeNumber(lcUsageMetadata.total_tokens)) {
            totalTokens = Math.round(lcUsageMetadata.total_tokens);
        }
        const lcCached = lcUsageMetadata.input_token_details?.cache_read;
        if (cachedInputTokens === null && isNonNegativeNumber(lcCached)) {
            cachedInputTokens = Math.round(lcCached);
        }
    }

    return {
        inputTokens,
        outputTokens,
        cachedInputTokens,
        totalTokens
    };
}

/**
 * Aggregates token counts across multiple LLM invocations belonging to a single Explain Code request.
 *
 * - If 0 LLM calls occurred (e.g. all fragments served from explanation cache), token counts are `0`
 *   (not missing: zero LLM tokens were consumed) and `tokensComplete` is `true`.
 * - If >= 1 LLM calls occurred:
 *   - Sums available input/output token counts separately.
 *   - If no call reported input tokens, `inputTokens` is `null` (missing).
 *   - If some calls reported tokens and others did not, `tokensComplete` is `false`.
 *
 * @param {Array<{ inputTokens: number|null, outputTokens: number|null, cachedInputTokens?: number|null }>|null|undefined} invocations
 * @param {number} llmCallsCount
 */
function aggregateInvocationUsages(invocations, llmCallsCount) {
    const list = Array.isArray(invocations) ? invocations : [];
    const totalCalls = Math.max(isNonNegativeNumber(llmCallsCount) ? Math.round(llmCallsCount) : 0, list.length);

    if (totalCalls === 0) {
        return {
            llmCalls: 0,
            inputTokens: 0,
            outputTokens: 0,
            cachedInputTokens: 0,
            inputKnownCalls: 0,
            outputKnownCalls: 0,
            tokensComplete: true
        };
    }

    let inputSum = 0;
    let inputKnownCalls = 0;
    let outputSum = 0;
    let outputKnownCalls = 0;
    let cachedSum = 0;
    let cachedKnownCalls = 0;

    for (const item of list) {
        if (item && isNonNegativeNumber(item.inputTokens)) {
            inputSum += Math.round(item.inputTokens);
            inputKnownCalls += 1;
        }
        if (item && isNonNegativeNumber(item.outputTokens)) {
            outputSum += Math.round(item.outputTokens);
            outputKnownCalls += 1;
        }
        if (item && isNonNegativeNumber(item.cachedInputTokens)) {
            cachedSum += Math.round(item.cachedInputTokens);
            cachedKnownCalls += 1;
        }
    }

    const inputTokens = inputKnownCalls > 0 ? inputSum : null;
    const outputTokens = outputKnownCalls > 0 ? outputSum : null;
    const cachedInputTokens = cachedKnownCalls > 0 ? cachedSum : null;
    const tokensComplete = inputKnownCalls === totalCalls && outputKnownCalls === totalCalls;

    return {
        llmCalls: totalCalls,
        inputTokens,
        outputTokens,
        cachedInputTokens,
        inputKnownCalls,
        outputKnownCalls,
        tokensComplete
    };
}

/**
 * Sanitizes and builds a strictly-typed usage record safe for local persistence.
 * Strips any unexpected fields so source code, explanations, prompts, and credentials can never be stored.
 */
function buildUsageRecord(input = {}) {
    const status = VALID_STATUSES.has(input.status) ? input.status : "failed";
    const provider = VALID_PROVIDERS.has(input.provider) ? input.provider : "unknown";
    const modelName = typeof input.modelName === "string" && input.modelName.trim()
        ? input.modelName.trim().slice(0, 120)
        : "not configured";

    const durationMs = isNonNegativeNumber(input.durationMs) ? Math.round(input.durationMs) : 0;
    const fragmentsTotal = isNonNegativeNumber(input.fragmentsTotal) ? Math.round(input.fragmentsTotal) : 0;
    const fragmentsExplained = isNonNegativeNumber(input.fragmentsExplained) ? Math.round(input.fragmentsExplained) : 0;
    const cachedFragments = isNonNegativeNumber(input.cachedFragments) ? Math.round(input.cachedFragments) : 0;
    const llmCalls = isNonNegativeNumber(input.llmCalls) ? Math.round(input.llmCalls) : 0;

    const inputTokens = normalizeNullableTokenCount(input.inputTokens);
    const outputTokens = normalizeNullableTokenCount(input.outputTokens);
    const cachedInputTokens = normalizeNullableTokenCount(input.cachedInputTokens);
    const tokensComplete = typeof input.tokensComplete === "boolean"
        ? input.tokensComplete
        : (llmCalls === 0 || (inputTokens !== null && outputTokens !== null));

    const costResult = estimateRequestCost({
        provider,
        modelName,
        llmCalls,
        inputTokens,
        outputTokens,
        cachedInputTokens,
        tokensComplete
    });

    const rawRecord = {
        id: typeof input.id === "string" && input.id.trim() ? input.id.trim() : crypto.randomUUID(),
        timestamp: typeof input.timestamp === "string" && !Number.isNaN(Date.parse(input.timestamp))
            ? input.timestamp
            : new Date().toISOString(),
        durationMs,
        status,
        provider,
        modelName,
        fragmentsTotal,
        fragmentsExplained,
        cachedFragments,
        llmCalls,
        inputTokens,
        outputTokens,
        cachedInputTokens,
        tokensComplete,
        estimatedCostUsd: costResult.estimatedUsd,
        costStatus: costResult.status,
        costPartial: costResult.partial,
        currency: costResult.currency || PRICING_CURRENCY,
        tariff: costResult.tariff
            ? {
                tariffId: costResult.tariff.tariffId,
                displayName: costResult.tariff.displayName,
                currency: costResult.tariff.currency,
                inputPer1M: costResult.tariff.inputPer1M,
                cachedInputPer1M: costResult.tariff.cachedInputPer1M,
                outputPer1M: costResult.tariff.outputPer1M,
                source: costResult.tariff.source,
                asOf: costResult.tariff.asOf
            }
            : null
    };

    const sanitized = {};
    for (const key of ALLOWED_RECORD_KEYS) {
        sanitized[key] = rawRecord[key];
    }
    return sanitized;
}

/**
 * Reads the persisted list of up to 50 recent usage records (most recent first).
 * @param {import('vscode').ExtensionContext} context
 */
function getUsageHistory(context) {
    const raw = context?.globalState?.get(USAGE_STORAGE_KEY);
    if (!Array.isArray(raw)) {
        return [];
    }
    return raw.slice(0, MAX_STORED_REQUESTS);
}

/**
 * Begins tracking a request before async execution so that if the user clears the dashboard
 * while a request is in flight, or if multiple requests finish back-to-back, history stays consistent.
 *
 * @param {import('vscode').ExtensionContext} context
 */
function createRequestTracker(context) {
    const startGeneration = context?.globalState ? getGeneration(context.globalState) : 0;
    const startedAtMs = Date.now();
    const timestamp = new Date(startedAtMs).toISOString();

    return {
        startedAtMs,
        timestamp,
        startGeneration
    };
}

/**
 * Appends a usage record to `context.globalState`, keeping at most the latest 50 requests.
 * If `tracker` is provided and `clearUsageHistory` was invoked after the request started,
 * the stale in-flight record is not written over the freshly cleared state.
 *
 * @param {import('vscode').ExtensionContext} context
 * @param {object} recordInput
 * @param {{ startGeneration?: number }|null} [tracker]
 */
async function recordUsageRequest(context, recordInput, tracker = null) {
    if (!context?.globalState || typeof context.globalState.update !== "function") {
        return null;
    }

    const record = buildUsageRecord(recordInput);
    const gs = context.globalState;

    return enqueueStorageOp(gs, async () => {
        if (tracker && typeof tracker.startGeneration === "number" && tracker.startGeneration !== getGeneration(gs)) {
            return null;
        }
        const existing = Array.isArray(gs.get(USAGE_STORAGE_KEY)) ? gs.get(USAGE_STORAGE_KEY) : [];
        const updated = [record, ...existing].slice(0, MAX_STORED_REQUESTS);
        await gs.update(USAGE_STORAGE_KEY, updated);
        return record;
    });
}

/**
 * Clears all stored usage statistics from `context.globalState`.
 * Does not touch explanation cache, userMind, or tarsConfiguration.
 *
 * @param {import('vscode').ExtensionContext} context
 */
async function clearUsageHistory(context) {
    if (!context?.globalState || typeof context.globalState.update !== "function") {
        return;
    }

    const gs = context.globalState;
    clearGenerations.set(gs, getGeneration(gs) + 1);

    return enqueueStorageOp(gs, async () => {
        await gs.update(USAGE_STORAGE_KEY, []);
    });
}

/**
 * Computes summary metrics over the retained requests (up to 50).
 *
 * @param {Array<object>} records
 */
function summarizeUsageHistory(records = []) {
    const retained = Array.isArray(records) ? records.slice(0, MAX_STORED_REQUESTS) : [];
    const totalRequests = retained.length;

    let completedCount = 0;
    let partialCount = 0;
    let failedCount = 0;
    let completedDurationSumMs = 0;

    let totalCachedFragments = 0;
    let totalFragments = 0;
    let totalLlmCalls = 0;

    let inputTokensSum = 0;
    let inputTokensKnownCount = 0;
    let inputTokensMissingCount = 0;

    let outputTokensSum = 0;
    let outputTokensKnownCount = 0;
    let outputTokensMissingCount = 0;

    let paidRequestsCount = 0;
    let paidAvailableCostCount = 0;
    let paidUnavailableCostCount = 0;
    let hasPartialRequestCost = false;
    let totalEstimatedCostUsd = 0;

    const modelCounts = {};
    const tariffsUsedMap = new Map();

    for (const rec of retained) {
        if (rec.status === "completed") {
            completedCount += 1;
            if (isNonNegativeNumber(rec.durationMs)) {
                completedDurationSumMs += rec.durationMs;
            }
        } else if (rec.status === "partial") {
            partialCount += 1;
        } else {
            failedCount += 1;
        }

        totalCachedFragments += isNonNegativeNumber(rec.cachedFragments) ? rec.cachedFragments : 0;
        totalFragments += isNonNegativeNumber(rec.fragmentsTotal) ? rec.fragmentsTotal : 0;
        totalLlmCalls += isNonNegativeNumber(rec.llmCalls) ? rec.llmCalls : 0;

        const modelLabel = rec.provider === "local"
            ? `${rec.modelName} (Local)`
            : rec.provider === "openai"
                ? `${rec.modelName} (OpenAI)`
                : `${rec.modelName}`;
        modelCounts[modelLabel] = (modelCounts[modelLabel] || 0) + 1;

        if (rec.inputTokens !== null && isNonNegativeNumber(rec.inputTokens)) {
            inputTokensSum += rec.inputTokens;
            inputTokensKnownCount += 1;
            if (rec.tokensComplete === false) {
                inputTokensMissingCount += 1;
            }
        } else {
            inputTokensMissingCount += 1;
        }

        if (rec.outputTokens !== null && isNonNegativeNumber(rec.outputTokens)) {
            outputTokensSum += rec.outputTokens;
            outputTokensKnownCount += 1;
            if (rec.tokensComplete === false) {
                outputTokensMissingCount += 1;
            }
        } else {
            outputTokensMissingCount += 1;
        }

        if (rec.provider === "openai") {
            paidRequestsCount += 1;
            if ((rec.costStatus === "available" || rec.costStatus === "partial") && isNonNegativeNumber(rec.estimatedCostUsd)) {
                totalEstimatedCostUsd += rec.estimatedCostUsd;
                paidAvailableCostCount += 1;
                if (rec.costPartial || rec.costStatus === "partial") {
                    hasPartialRequestCost = true;
                }
                if (rec.tariff?.tariffId) {
                    tariffsUsedMap.set(rec.tariff.tariffId, rec.tariff);
                }
            } else {
                paidUnavailableCostCount += 1;
            }
        }
    }

    const averageCompletedDurationMs = completedCount > 0
        ? Math.round(completedDurationSumMs / completedCount)
        : null;

    let totalCostStatus = "not_applicable";
    let totalCostUsd = null;
    let totalCostPartial = false;

    if (paidRequestsCount > 0) {
        if (paidAvailableCostCount === 0) {
            totalCostStatus = "unavailable";
            totalCostUsd = null;
            totalCostPartial = false;
        } else {
            totalCostUsd = Number(totalEstimatedCostUsd.toFixed(8));
            totalCostPartial = paidUnavailableCostCount > 0 || hasPartialRequestCost;
            totalCostStatus = totalCostPartial ? "partial" : "available";
        }
    }

    return {
        totalRequests,
        maxStoredRequests: MAX_STORED_REQUESTS,
        completedCount,
        partialCount,
        failedCount,
        averageCompletedDurationMs,
        totalFragments,
        totalCachedFragments,
        totalLlmCalls,
        inputTokens: {
            total: inputTokensKnownCount > 0 ? inputTokensSum : null,
            knownRequests: inputTokensKnownCount,
            partial: inputTokensKnownCount > 0 && inputTokensMissingCount > 0
        },
        outputTokens: {
            total: outputTokensKnownCount > 0 ? outputTokensSum : null,
            knownRequests: outputTokensKnownCount,
            partial: outputTokensKnownCount > 0 && outputTokensMissingCount > 0
        },
        cost: {
            status: totalCostStatus,
            totalUsd: totalCostUsd,
            currency: PRICING_CURRENCY,
            partial: totalCostPartial,
            paidRequestsCount,
            pricedRequestsCount: paidAvailableCostCount,
            unpricedRequestsCount: paidUnavailableCostCount,
            tariffsUsed: Array.from(tariffsUsedMap.values())
        },
        modelCounts
    };
}

module.exports = {
    USAGE_STORAGE_KEY,
    MAX_STORED_REQUESTS,
    ALLOWED_RECORD_KEYS,
    normalizeInvocationUsage,
    aggregateInvocationUsages,
    buildUsageRecord,
    getUsageHistory,
    createRequestTracker,
    recordUsageRequest,
    clearUsageHistory,
    summarizeUsageHistory
};
