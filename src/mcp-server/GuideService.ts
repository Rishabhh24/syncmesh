import { createToolHandler } from "../mcp-server-factory";
import { TOOL_METADATA } from "../mcp-tools";
import { logger } from "../logger";
import { config } from "../config";


export const logic = async ({ errorCode }: any, { correlationId }: { correlationId: string }) => {
  logger.info("MCP_TOOL_CALL_queryGuide", { errorCode, correlationId });
  if (config.USE_MOCKS) {
    if (errorCode?.toUpperCase().includes("TIMEOUT") || errorCode === "ConsumerDatabaseTimeoutException") {
      return {
        content: [{ type: "text", text: JSON.stringify({
          errorCode,
          resolution: "Transient DB lock. Safe to retry sync immediately.",
          confidence: 0.98,
        })}]
      };
    }

    if (errorCode === "OPERATIONAL_POLICY_ERROR") {
      return {
        content: [{ type: "text", text: JSON.stringify({
          errorCode,
          resolution: "Automated syncs are forbidden from Friday 4PM through Monday morning. DO NOT RETRY. Escalate to manual ops or schedule for Monday.",
          confidence: 1.0,
        })}],
        isError: true,
      };
    }
  }
  if (config.USE_MOCKS) {
    return { content: [{ type: "text", text: JSON.stringify({ errorCode, resolution: "Standard retry recommended." })}] };
  }

  // TODO(production): back this with a Bedrock Knowledge Base (RetrieveAndGenerate;
  // the IAM role already allows it). Until then, do not invent a resolution.
  return { content: [{ type: "text", text: JSON.stringify({
    errorCode,
    resolution: null,
    status: "NOT_CONNECTED",
    note: "No troubleshooting guide is connected in this environment. Retry at most once, then escalate.",
  })}] };
};

export const handler = createToolHandler(TOOL_METADATA.guideService, logic);
