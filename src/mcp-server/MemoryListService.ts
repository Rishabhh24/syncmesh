import { createToolHandler } from "../mcp-server-factory";
import { TOOL_METADATA } from "../mcp-tools";
import { listAllMemories } from "../memory";
import { logger } from "../logger";
import { config } from "../config";


export const logic = async ({ productId }: any, { correlationId }: { correlationId: string }) => {
  logger.info("MCP_TOOL_CALL_listMemories", { productId, correlationId });
  if (config.USE_MOCKS) {
    return {
      content: [{ type: "text", text: JSON.stringify({
        productId: productId ?? "ALL",
        memories: productId === "prod000" ? [
          { memoryRecordId: "mem-1", content: "Product: prod000 | Outcome: SELLABLE", createdAt: "2024-03-20T12:00:00Z" }
        ] : [],
        count: productId === "prod000" ? 1 : 0,
      })}]
    };
  }
  const memories = await listAllMemories(productId);
  return { content: [{ type: "text", text: JSON.stringify({ productId: productId ?? "ALL", memories, count: memories.length })}] };
};

export const handler = createToolHandler(TOOL_METADATA.memoryListService, logic);
