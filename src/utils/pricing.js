/**
 * Local pricing table and cost estimation for paid cloud LLM providers (CR3).
 *
 * All prices are expressed in USD per 1,000,000 tokens (1M tokens).
 * Estimates are computed locally from token counts reported by the API and the
 * configured tariff below; they are indicative estimates, not certified billing amounts.
 */

const PRICING_SOURCE = "OpenAI API Pricing (Standard Tier)";
const PRICING_AS_OF = "2026-12-01";
const PRICING_CURRENCY = "USD";

const OPENAI_MODEL_PRICING = Object.freeze({
    "gpt-4o": Object.freeze({
        tariffId: "openai:gpt-4o",
        displayName: "GPT-4o",
        currency: PRICING_CURRENCY,
        inputPer1M: 2.50,
        cachedInputPer1M: 1.25,
        outputPer1M: 10.00,
        source: PRICING_SOURCE,
        asOf: PRICING_AS_OF
    }),
    "gpt-4o-mini": Object.freeze({
        tariffId: "openai:gpt-4o-mini",
        displayName: "GPT-4o Mini",
        currency: PRICING_CURRENCY,
        inputPer1M: 0.15,
        cachedInputPer1M: 0.075,
        outputPer1M: 0.60,
        source: PRICING_SOURCE,
        asOf: PRICING_AS_OF
    }),
    "gpt-4.1": Object.freeze({
        tariffId: "openai:gpt-4.1",
        displayName: "GPT-4.1",
        currency: PRICING_CURRENCY,
        inputPer1M: 2.00,
        cachedInputPer1M: 0.50,
        outputPer1M: 8.00,
        source: PRICING_SOURCE,
        asOf: PRICING_AS_OF
    }),
    "gpt-4.1-mini": Object.freeze({
        tariffId: "openai:gpt-4.1-mini",
        displayName: "GPT-4.1 Mini",
        currency: PRICING_CURRENCY,
        inputPer1M: 0.40,
        cachedInputPer1M: 0.10,
        outputPer1M: 1.60,
        source: PRICING_SOURCE,
        asOf: PRICING_AS_OF
    }),
    "gpt-4.1-nano": Object.freeze({
        tariffId: "openai:gpt-4.1-nano",
        displayName: "GPT-4.1 Nano",
        currency: PRICING_CURRENCY,
        inputPer1M: 0.10,
        cachedInputPer1M: 0.025,
        outputPer1M: 0.40,
        source: PRICING_SOURCE,
        asOf: PRICING_AS_OF
    }),
    "gpt-4-turbo": Object.freeze({
        tariffId: "openai:gpt-4-turbo",
        displayName: "GPT-4 Turbo",
        currency: PRICING_CURRENCY,
        inputPer1M: 10.00,
        cachedInputPer1M: null,
        outputPer1M: 30.00,
        source: PRICING_SOURCE,
        asOf: PRICING_AS_OF
    }),
    "gpt-3.5-turbo": Object.freeze({
        tariffId: "openai:gpt-3.5-turbo",
        displayName: "GPT-3.5 Turbo",
        currency: PRICING_CURRENCY,
        inputPer1M: 0.50,
        cachedInputPer1M: null,
        outputPer1M: 1.50,
        source: PRICING_SOURCE,
        asOf: PRICING_AS_OF
    })
});

function isFiniteNonNegativeNumber(value) {
    return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/**
 * Resolves the tariff entry for a given provider and model name.
 * Local models ("local") are never billed as paid cloud API calls.
 *
 * @param {string} provider - "openai" | "local"
 * @param {string} modelName - Model identifier (e.g. "gpt-4o", "gpt-4o-2024-08-06")
 * @returns {object|null} Tariff entry or null if not applicable / unknown
 */
function resolveModelTariff(provider, modelName) {
    if (provider !== "openai" || typeof modelName !== "string" || !modelName.trim()) {
        return null;
    }

    const normalized = modelName.trim().toLowerCase();
    if (Object.prototype.hasOwnProperty.call(OPENAI_MODEL_PRICING, normalized)) {
        return OPENAI_MODEL_PRICING[normalized];
    }

    // Match versioned OpenAI model snapshots (longest prefix first so "gpt-4o-mini-*" matches before "gpt-4o-*")
    const keysByLength = Object.keys(OPENAI_MODEL_PRICING).sort((a, b) => b.length - a.length);
    for (const key of keysByLength) {
        if (normalized.startsWith(`${key}-`)) {
            return OPENAI_MODEL_PRICING[key];
        }
    }

    return null;
}

/**
 * Estimates the cost of a single request given its provider, model, LLM call count, and token usage.
 *
 * Rules:
 * - Local provider ("local") -> status: "not_applicable", estimatedUsd: null
 * - Paid provider ("openai") with 0 LLM calls (e.g. 100% explanation cache hit or pre-call error) ->
 *   status: "available", estimatedUsd: 0, partial: false
 * - Paid provider ("openai") with >= 1 LLM calls:
 *   - If tariff is unknown or no complete input+output token counts are available ->
 *     status: "unavailable", estimatedUsd: null
 *   - Otherwise computes cost from input, provider-cached input (subtracted from base input tokens
 *     when cachedInputPer1M is defined to avoid double-charging), and output tokens.
 *   - If some calls in the request lacked token counts (`tokensComplete === false`), marks `partial: true`.
 *
 * @param {{
 *   provider: string,
 *   modelName: string,
 *   llmCalls?: number,
 *   inputTokens: number|null,
 *   outputTokens: number|null,
 *   cachedInputTokens?: number|null,
 *   tokensComplete?: boolean
 * }} params
 */
function estimateRequestCost({
    provider,
    modelName,
    llmCalls = 0,
    inputTokens,
    outputTokens,
    cachedInputTokens = null,
    tokensComplete = true
}) {
    if (provider === "local") {
        return {
            status: "not_applicable",
            estimatedUsd: null,
            currency: PRICING_CURRENCY,
            partial: false,
            tariff: null
        };
    }

    const tariff = resolveModelTariff(provider, modelName);
    const tariffMeta = tariff
        ? {
            tariffId: tariff.tariffId,
            displayName: tariff.displayName,
            currency: tariff.currency,
            inputPer1M: tariff.inputPer1M,
            cachedInputPer1M: tariff.cachedInputPer1M,
            outputPer1M: tariff.outputPer1M,
            source: tariff.source,
            asOf: tariff.asOf
        }
        : null;

    if (llmCalls === 0) {
        return {
            status: "available",
            estimatedUsd: 0,
            currency: PRICING_CURRENCY,
            partial: false,
            tariff: tariffMeta
        };
    }

    if (!tariff) {
        return {
            status: "unavailable",
            estimatedUsd: null,
            currency: PRICING_CURRENCY,
            partial: false,
            tariff: null
        };
    }

    if (!isFiniteNonNegativeNumber(inputTokens) || !isFiniteNonNegativeNumber(outputTokens)) {
        return {
            status: "unavailable",
            estimatedUsd: null,
            currency: tariff.currency,
            partial: false,
            tariff: tariffMeta
        };
    }

    const hasCachedTariff = isFiniteNonNegativeNumber(tariff.cachedInputPer1M);
    const rawCached = isFiniteNonNegativeNumber(cachedInputTokens) ? cachedInputTokens : 0;
    const effectiveCached = hasCachedTariff ? Math.min(rawCached, inputTokens) : 0;
    const uncachedInput = inputTokens - effectiveCached;

    const inputCost = (uncachedInput / 1_000_000) * tariff.inputPer1M;
    const cachedCost = hasCachedTariff ? (effectiveCached / 1_000_000) * tariff.cachedInputPer1M : 0;
    const outputCost = (outputTokens / 1_000_000) * tariff.outputPer1M;
    const totalUsd = Number((inputCost + cachedCost + outputCost).toFixed(8));

    return {
        status: tokensComplete ? "available" : "partial",
        estimatedUsd: totalUsd,
        currency: tariff.currency,
        partial: !tokensComplete,
        tariff: tariffMeta
    };
}

module.exports = {
    OPENAI_MODEL_PRICING,
    PRICING_CURRENCY,
    PRICING_SOURCE,
    PRICING_AS_OF,
    resolveModelTariff,
    estimateRequestCost
};
