import { z } from "zod";

/**
 * Validates and exports environment configuration.
 * Hardcoded defaults allow for "Zero-Config" local development/evaluation.
 * Values can be overridden by environment variables in AWS Lambda.
 */

const envSchema = z.object({
  AWS_REGION: z.string().default("us-east-1"),
  USE_MOCKS: z.string().transform((v) => v.toLowerCase() === "true").default("true"),
  DEBUG_LOGS: z.string().transform((v) => v.toLowerCase() === "true").default("true"),
  AGENTCORE_MEMORY_ID: z.string().default("mock-valid-id-1234567890"),
  AGENTCORE_NAMESPACE: z.string().default("operations-hub"),
  MCP_SERVER_URLS: z.string().optional().transform((v) => {
    if (!v) return new Map<string, string>();
    const mapping = new Map<string, string>();
    v.split(",").map(i => i.trim()).forEach(item => {
      const [key, ...urlParts] = item.split(":");
      if (key && urlParts.length > 0) {
        mapping.set(key, urlParts.join(":"));
      }
    });
    return mapping;
  }),
  WEB_DB_LOG_GROUP: z.string().optional(),
  // Models. The ID picks the provider (see llm.ts): "claude-…" → Anthropic API,
  // Bedrock IDs ("us.amazon.nova-pro-v1:0", "us.anthropic.…") → Amazon Bedrock.
  // Deployed values are set in serverless.yml.
  AGENT_MODEL_ID: z.string().default("claude-sonnet-5-5"),
  MAX_TOOL_CALLS: z.string().transform((v) => parseInt(v, 10)).default("15"),
  CLASSIFIER_MODEL_ID: z.string().default("claude-haiku-5-5"),
  INTERNAL_KEY:      z.string().optional(),       // Shared secret checked on every Lambda (see auth.ts)
  CHANGE_FREEZE_TZ:  z.string().default("America/New_York"), // Timezone for the Fri 16:00 → Mon 09:00 sync freeze
  GUARDRAIL_ID:      z.string().optional(),       // Bedrock Guardrail ID — omit to skip guardrail checks
  GUARDRAIL_VERSION: z.string().default("DRAFT"), // "DRAFT" targets the latest saved version
  L2_MODEL_ID: z.string().default("claude-sonnet-5-5"),
  // Judges differ from the agent model so it is not grading itself.
  EVAL_JUDGE1_MODEL_ID: z.string().default("claude-opus-5-5"),
  EVAL_JUDGE2_MODEL_ID: z.string().default("claude-haiku-5-5"),
  DDB_TABLE_INVENTORY: z.string().default("DiagInventory-dev"),
  DDB_TABLE_PRICING: z.string().default("DiagPricing-dev"),
  DDB_TABLE_PIM: z.string().default("DiagPim-dev"),
  DDB_TABLE_WEB: z.string().default("DiagWeb-dev"),
});

export const config = envSchema.parse(process.env);
