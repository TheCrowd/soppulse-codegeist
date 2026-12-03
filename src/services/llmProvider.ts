export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export type LlmTier = 'haiku' | 'sonnet' | 'opus';

export interface LlmCompletionResult {
  text: string;
  engine: string;
  modelId: string;
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  };
}

interface ForgeModelInfo {
  model: string;
  status: 'active' | 'deprecated';
}

// Cache discovered active models for the warm Forge Lambda container lifetime
let cachedActiveModels: string[] | null = null;

/**
 * Extracts sortable version tuple from model IDs:
 *   claude-sonnet-5-5 -> [5, 5, 0]
 *   claude-sonnet-5   -> [5, 0, 0]
 *   claude-haiku-4-5-20251001 -> [4, 5, 20251001]
 */
export function parseModelVersionTuple(modelId: string): [number, number, number] {
  const match = modelId.match(/(?:haiku|sonnet|opus)-(\d+)(?:-(\d{1,2}))?(?:-(\d{8}))?/i);
  if (!match) return [0, 0, 0];
  return [
    Number(match[1] ?? 0),
    Number(match[2] ?? 0),
    Number(match[3] ?? 0),
  ];
}

function compareVersionsDesc(a: string, b: string): number {
  const va = parseModelVersionTuple(a);
  const vb = parseModelVersionTuple(b);
  if (vb[0] !== va[0]) return vb[0] - va[0];
  if (vb[1] !== va[1]) return vb[1] - va[1];
  return vb[2] - va[2];
}

/**
 * Picks the newest ACTIVE Claude model matching the requested capability tier.
 *   - 'haiku'  -> Fast Drafter (e.g. claude-haiku-5-5)
 *   - 'sonnet' -> Stronger Independent Judge (e.g. claude-sonnet-5-5)
 *   - 'opus'   -> Frontier Deep Reasoning (e.g. claude-opus-5-5)
 */
export function selectBestModelForTier(activeModels: string[], tier: LlmTier): string | null {
  if (activeModels.length === 0) return null;

  const fallbackOrder: Record<LlmTier, LlmTier[]> = {
    haiku: ['haiku', 'sonnet', 'opus'],
    sonnet: ['sonnet', 'opus', 'haiku'],
    opus: ['opus', 'sonnet', 'haiku'],
  };

  for (const candidateTier of fallbackOrder[tier]) {
    const matches = activeModels
      .filter((m) => m.toLowerCase().includes(candidateTier))
      .sort(compareVersionsDesc);
    if (matches.length > 0) {
      return matches[0];
    }
  }

  return [...activeModels].sort(compareVersionsDesc)[0] ?? null;
}

/**
 * Unified Zero-Egress Tiered LLM Provider ("Runs on Atlassian")
 *
 * Uses @forge/llm's dynamic list() API to select the newest ACTIVE model per tier:
 * - Fast Drafter:  tier = 'haiku'  (e.g., claude-haiku-5-5)
 * - Strong Judge:  tier = 'sonnet' (e.g., claude-sonnet-5-5)
 *
 * Omits temperature/top_p per Atlassian 2026 Forge LLM guidelines so newer Claude 5/5.5
 * models never reject sampling parameters, and formats messages using canonical ContentPart[].
 */
export async function completeWithLlm(params: {
  messages: LlmMessage[];
  tier?: LlmTier;
  maxTokens?: number;
}): Promise<LlmCompletionResult | null> {
  const tier: LlmTier = params.tier ?? 'haiku';
  const maxTokens = params.maxTokens ?? 2400;

  try {
    const forgeLlm = (await import('@forge/llm')) as unknown as {
      list?: () => Promise<{ models?: ForgeModelInfo[] }>;
      chat?: (req: {
        model: string;
        messages: Array<{ role: string; content: Array<{ type: 'text'; text: string }> }>;
        max_completion_tokens?: number;
      }) => Promise<{
        usage?: {
          input_tokens?: number;
          output_tokens?: number;
          total_tokens?: number;
          input_token?: number;
          output_token?: number;
          total_token?: number;
        };
        choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
      }>;
    };

    if (typeof forgeLlm.chat !== 'function') {
      return null;
    }

    // 1. Dynamically discover ACTIVE models via @forge/llm list()
    if (!cachedActiveModels && typeof forgeLlm.list === 'function') {
      try {
        const listRes = await forgeLlm.list();
        const active = (listRes?.models ?? [])
          .filter((m) => m.status === 'active')
          .map((m) => m.model);
        if (active.length > 0) {
          cachedActiveModels = active;
          console.log('[SOPPulse LLM] Discovered ACTIVE @forge/llm models:', active.join(', '));
        }
      } catch (listErr) {
        console.warn(
          '[SOPPulse LLM] list() failed, falling back to default Claude 5.5 tier IDs:',
          listErr instanceof Error ? listErr.message : String(listErr)
        );
      }
    }

    const defaultByTier: Record<LlmTier, string> = {
      haiku: 'claude-haiku-5-5',
      sonnet: 'claude-sonnet-5-5',
      opus: 'claude-opus-5-5',
    };

    const chosenModel =
      (cachedActiveModels ? selectBestModelForTier(cachedActiveModels, tier) : null) ??
      defaultByTier[tier];

    const startMs = Date.now();
    const formattedMessages = params.messages.map((m) => ({
      role: m.role,
      content: [{ type: 'text' as const, text: m.content }],
    }));

    const response = await forgeLlm.chat({
      model: chosenModel,
      messages: formattedMessages,
      max_completion_tokens: maxTokens,
    });

    const elapsedMs = Date.now() - startMs;
    const rawContent = response?.choices?.[0]?.message?.content;
    const text =
      typeof rawContent === 'string'
        ? rawContent
        : Array.isArray(rawContent)
          ? rawContent.map((part) => part.text ?? '').join('')
          : '';

    const usage = {
      inputTokens: response?.usage?.input_tokens ?? response?.usage?.input_token,
      outputTokens: response?.usage?.output_tokens ?? response?.usage?.output_token,
      totalTokens: response?.usage?.total_tokens ?? response?.usage?.total_token,
    };

    console.log(
      `[SOPPulse LLM] Success | tier=${tier} | model=${chosenModel} | elapsed=${elapsedMs}ms | tokens=${usage.totalTokens ?? 'n/a'}`
    );

    if (text.trim().length > 0) {
      return {
        text: text.trim(),
        modelId: chosenModel,
        engine: `forge-llm:${chosenModel} (Zero-Egress)`,
        usage,
      };
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // Only log unexpected runtime errors inside Forge Cloud (suppress expected offline env errors)
    if (!/outside.*forge|not running in forge|FORGE/i.test(msg)) {
      console.warn(`[SOPPulse LLM] Fallback triggered for tier=${tier}: ${msg}`);
    }
  }

  return null;
}

/**
 * Safely parses a JSON object from an LLM response (stripping markdown code fences if present).
 */
export function parseJsonFromLlm<T>(rawText: string): T | null {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}
