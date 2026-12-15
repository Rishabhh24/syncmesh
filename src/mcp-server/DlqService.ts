import { createToolHandler } from "../mcp-server-factory";
import { TOOL_METADATA } from "../mcp-tools";
import { logger } from "../logger";
import { config } from "../config";


export const logic = async ({ productId }: any, { correlationId }: { correlationId: string }) => {
  logger.info("MCP_TOOL_CALL_checkDeadLetterQueue", { productId, correlationId });
  if (config.USE_MOCKS) {
    if (productId === "prod_dlq" || productId === "prod_l2") {
      return { content: [{ type: "text", text: JSON.stringify({ inDLQ: true, errorCode: "ConsumerDatabaseTimeoutException" }) }] };
    }
    return { content: [{ type: "text", text: JSON.stringify({ inDLQ: false }) }] };
  }
  // TODO(production): connect to the real sync DLQ (SQS ReceiveMessage with a
  // productId filter, or a CloudWatch metric). Until then, say so explicitly
  // rather than reporting a clean queue we never checked.
  return { content: [{ type: "text", text: JSON.stringify({
    productId,
    inDLQ: null,
    status: "NOT_CONNECTED",
    note: "The DLQ check is not connected to a queue in this environment. Treat DLQ state as unknown.",
  })}] };
};

export const handler = createToolHandler(TOOL_METADATA.dlqService, logic);
