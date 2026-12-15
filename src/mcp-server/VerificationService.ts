import { createToolHandler } from "../mcp-server-factory";
import { TOOL_METADATA } from "../mcp-tools";
import { logger } from "../logger";
import { config } from "../config";
import { DynamoDBService } from "../services/DynamoDBService";


export const logic = async ({ productId }: any, { correlationId }: { correlationId: string }) => {
  logger.info("MCP_TOOL_CALL_verifyWebState", { productId, correlationId });
  if (config.USE_MOCKS) {
    // Return the "corrected" state for verification
    const isGift = productId?.startsWith("GFT-") || productId?.startsWith("SAMPLE-");
    const webPrice = isGift ? 0
      : (productId === "prod666" || productId === "prod_9982" || productId === "prod000") ? 24.99
      : 199.99;
    const webInventory = (productId === "prod000" || productId === "prod_dlq" || productId === "prod_9982" || productId === "prod777") ? 150 : 100;
    
    // Scenario 7 Handoff: If it's prod_l2, it stays NOT_SELLABLE despite sync
    if (productId === "prod_l2") {
      return {
        content: [{ type: "text", text: JSON.stringify({
          productId,
          status: "NOT_SELLABLE",
          reason: ["inventory", "persistent_lock"],
          note: "Web remains out of sync due to persistent infrastructure locks."
        })}]
      };
    }
    return {
      content: [{ type: "text", text: JSON.stringify({
        productId,
        status: "SELLABLE",
        webPrice,
        webInventory,
        // After a PIM sync the web name matches the PIM record
        ...(productId === "prod_pim" ? { productName: "Premium Cotton T-Shirt" } : {}),
        verifiedAt: new Date().toISOString(),
        note: "Post-sync verification successful."
      })}]
    };
  }

  // Production: re-read the live web record. Never assume the sync worked.
  const item = await DynamoDBService.getItem<any>(config.DDB_TABLE_WEB, { productId });
  if (!item) {
    return { content: [{ type: "text", text: JSON.stringify({ productId, status: "NOT_FOUND", error: "Product not found on Web site", verifiedAt: new Date().toISOString() }) }] };
  }

  return {
    content: [{ type: "text", text: JSON.stringify({
      productId,
      status: item.status ?? "UNKNOWN",
      webPrice: item.webPrice,
      webInventory: item.webInventory,
      reason: item.reason ?? [],
      verifiedAt: new Date().toISOString(),
    })}]
  };
};

export const handler = createToolHandler(TOOL_METADATA.verificationService, logic);
