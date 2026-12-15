/**
 * llm.ts — Model provider layer.
 *
 * SyncMesh can run its LLM calls on Amazon Bedrock or on the Anthropic API.
 * The provider is chosen by the model ID, so a deployment switches with config only:
 *
 *   "claude-sonnet-5-5", "claude-haiku-5-5"     → Anthropic API (needs ANTHROPIC_API_KEY)
 *   "us.amazon.nova-pro-v1:0", "us.anthropic.…"  → Amazon Bedrock (IAM credentials)
 *
 * Two entry points:
 *   createAgentModel() — a Strands model for agents that call tools (orchestrator, L2 Detective)
 *   generateText()     — a single prompt → text call (classifier, eval judges)
 */
import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import Anthropic from "@anthropic-ai/sdk";
import { BedrockModel } from "@strands-agents/sdk";
import type { Model } from "@strands-agents/sdk";
import { AnthropicModel } from "@strands-agents/sdk/models/anthropic";
import { config } from "./config";

/** Anthropic API model IDs start with "claude-"; Bedrock IDs carry a provider prefix. */
export function isAnthropicApiModel(modelId: string): boolean {
  return modelId.startsWith("claude-");
}

export function providerName(modelId: string): "anthropic" | "bedrock" {
  return isAnthropicApiModel(modelId) ? "anthropic" : "bedrock";
}

/** Strands model for tool-using agents. */
export function createAgentModel(modelId: string): Model<any> {
  if (isAnthropicApiModel(modelId)) {
    // Reads ANTHROPIC_API_KEY from the environment.
    return new AnthropicModel({ modelId, maxTokens: 4096 });
  }
  return new BedrockModel({ modelId, region: config.AWS_REGION, stream: false });
}

let bedrockClient: BedrockRuntimeClient | undefined;
let anthropicClient: Anthropic | undefined;

/** One prompt in, the model's text out. Used where no tools are needed. */
export async function generateText(modelId: string, prompt: string, maxTokens: number): Promise<string> {
  if (isAnthropicApiModel(modelId)) {
    anthropicClient ??= new Anthropic(); // reads ANTHROPIC_API_KEY
    const response = await anthropicClient.messages.create({
      model: modelId,
      max_tokens: maxTokens,
      messages: [{ role: "user", content: prompt }],
    });
    const block = response.content.find(b => b.type === "text");
    return block && block.type === "text" ? block.text : "";
  }

  // Converse API: one request/response shape for every Bedrock model (Nova, Claude, Llama).
  bedrockClient ??= new BedrockRuntimeClient({ region: config.AWS_REGION });
  const response = await bedrockClient.send(new ConverseCommand({
    modelId,
    messages: [{ role: "user", content: [{ text: prompt }] }],
    inferenceConfig: { maxTokens },
  }));
  return response.output?.message?.content?.find(c => typeof c.text === "string")?.text ?? "";
}
