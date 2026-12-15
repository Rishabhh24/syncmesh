import { createToolHandler } from "../mcp-server-factory";
import { TOOL_METADATA } from "../mcp-tools";
import { logger } from "../logger";
import { config } from "../config";
import { deleteMemory } from "../memory";


export const logic = async ({ memoryContentId }: any, { correlationId }: { correlationId: string }) => {
  logger.info("MCP_TOOL_CALL_deleteMemory", { memoryContentId, correlationId });
  if (config.USE_MOCKS) {
    return {
      content: [{ type: "text", text: JSON.stringify({ memoryContentId, deleted: true, note: "Mock mode — no real memory was deleted" })}]
    };
  }
  const deleted = await deleteMemory(memoryContentId);
  return { content: [{ type: "text", text: JSON.stringify({ memoryRecordId: memoryContentId, deleted })}] };
};

export const handler = createToolHandler(TOOL_METADATA.memoryDeleteService, logic);
