import { createToolHandler } from "../mcp-server-factory";
import { TOOL_METADATA } from "../mcp-tools";
import { logger } from "../logger";
import { DynamoDBService } from "../services/DynamoDBService";
import { config } from "../config";


export const logic = async ({ productId }: any, { correlationId }: { correlationId: string }) => {
  logger.info("MCP_TOOL_CALL_checkWebDatabase", { productId, correlationId });
  if (config.USE_MOCKS) {
    if (productId === "prod000") return { content: [{ type: "text", text: JSON.stringify({ productId, webInventory: 0, webPrice: 0, status: "NOT_SELLABLE", reason: ["inventory", "pricing"] })}] };
    if (productId === "prod666") return { content: [{ type: "text", text: JSON.stringify({ productId, webInventory: 100, webPrice: 9.99, status: "SELLABLE", note: "User says price is wrong" }) }] };
    if (productId === "SKU 1029" || productId === "sku 1029" || productId === "1029") return { content: [{ type: "text", text: JSON.stringify({ productId, status: "SELLABLE", note: "Recently fixed" }) }] };
    if (productId === "prod_9982") return { content: [{ type: "text", text: JSON.stringify({ productId, webInventory: 0, webPrice: 0, status: "NOT_SELLABLE", reason: ["inventory", "pricing", "pim"] }) }] };
    // PIM-only defect: stock and price are fine, but the web shows a stale product name
    if (productId === "prod_pim") return { content: [{ type: "text", text: JSON.stringify({ productId, webInventory: 100, webPrice: 199.99, status: "SELLABLE", productName: "Classic Crew Sock", reason: ["pim"] }) }] };
    if (productId === "prod_dlq" || productId === "prod_l2") return { content: [{ type: "text", text: JSON.stringify({ productId, status: "NOT_SELLABLE", reason: ["inventory"] }) }] };
    if (productId === "GFT-404") return { content: [{ type: "text", text: JSON.stringify({ productId, status: "SELLABLE", webPrice: 0, note: "Promotional Gift" }) }] };
    if (productId === "prod777") return { content: [{ type: "text", text: JSON.stringify({ productId, status: "NOT_SELLABLE", reason: ["inventory"] }) }] };
    
    return {
      content: [{ type: "text", text: JSON.stringify({
        productId,
        webInventory: 100,
        webPrice: 199.99,
        status: "SELLABLE",
        reason: [],
        associatedSkus: ["SKU_MOCK_1"]
      })}]
    };
  }
  
  // Production: Query DynamoDB
  const item = await DynamoDBService.getItem<any>(config.DDB_TABLE_WEB, { productId });
  
  if (!item) {
    return { content: [{ type: "text", text: JSON.stringify({ productId, status: "NOT_FOUND", error: "Product not found on Web site" })}] };
  }

  return { content: [{ type: "text", text: JSON.stringify(item)}] };
};

export const handler = createToolHandler(TOOL_METADATA.webDatabaseService, logic);
