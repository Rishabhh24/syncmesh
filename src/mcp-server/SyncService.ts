import { createToolHandler } from "../mcp-server-factory";
import { TOOL_METADATA } from "../mcp-tools";
import { logger } from "../logger";
import { DynamoDBService } from "../services/DynamoDBService";
import { config } from "../config";
import { isGiftSku } from "../business-rules";


// Module-level state for mock retries. 
// Keyed by correlationId to prevent state leakage across different user requests.
const syncAttempts = new Map<string, number>();

export const logic = async ({ productId, skuId, syncType }: any, { correlationId }: { correlationId: string }) => {
  const target = productId ?? skuId ?? "unknown";
  logger.info(`MCP_TOOL_CALL_triggerAutoSync_${syncType}`, { target, correlationId });
  const syncId = `sync-${syncType}-${Date.now()}`;

  // Session-scoped keying
  const sessionKey = `${correlationId}:${target}`;
  const attempt = (syncAttempts.get(sessionKey) || 0) + 1;
  syncAttempts.set(sessionKey, attempt);

  // Auto-cleanup to prevent memory leaks on warm containers
  if (attempt === 1) {
    // unref(): this timer must not keep a CLI or eval process alive for a minute
    setTimeout(() => syncAttempts.delete(sessionKey), 60000).unref();
  }

  if (config.USE_MOCKS) {
    if (target === "prod777" && attempt === 1) {
      throw new Error("HTTP_503_SERVICE_UNAVAILABLE: Upstream sync-bus is temporarily overwhelmed.");
    }

    if ((target === "prod_dlq" || target === "prod_l2") && attempt >= 3) {
      return {
        content: [{ type: "text", text: JSON.stringify({
          syncId,
          status: "SYNC_FAILED",
          errorCode: "PERSISTENT_DB_LOCK",
          message: "Sync failed critically after multiple retries. Systemic infrastructure issue suspected."
        })}],
        isError: true
      };
    }
    await new Promise(r => setTimeout(r, 500));

    const isSimulatedFailure = target === "prod-failure";

    if (isSimulatedFailure) {
      return {
        content: [{ type: "text", text: JSON.stringify({
          syncId,
          status: "SYNC_FAILED",
          syncType,
          target,
          errorCode: "CONSUMERDATABASETIMEOUTEXCEPTION",
          message: "Sync failed — DLQ message detected. Call queryGuide for resolution.",
        })}],
        isError: true,
      };
    }

    return {
      content: [{ type: "text", text: JSON.stringify({
        syncId,
        status: "SYNC_TRIGGERED",
        syncType,
        target,
        estimatedCompletionMs: 500,
        message: "Sync job dispatched. Call verifyWebState after ~1 second to confirm.",
      })}]
    };
  }

  return liveSync({ productId, skuId, syncType, syncId });
};

// ── Production sync ──────────────────────────────────────────────────────────

const REASON_FOR_SYNC: Record<string, string> = { price: "pricing", inventory: "inventory", pim: "pim" };

function syncFailed(syncId: string, syncType: string, productId: string | undefined, error: string) {
  return {
    content: [{ type: "text", text: JSON.stringify({ syncId, status: "SYNC_FAILED", syncType, productId, error }) }],
    isError: true,
  };
}

async function liveSync({ productId, skuId, syncType, syncId }: { productId?: string; skuId?: string; syncType: string; syncId: string }) {
  // The web record is keyed by productId, so a SKU alone is not enough.
  if (!productId) {
    return syncFailed(syncId, syncType, productId, "productId is required to sync the web record (pass skuId as well for inventory).");
  }

  try {
    const key = { productId };
    const webItem = await DynamoDBService.getItem<any>(config.DDB_TABLE_WEB, key);
    if (!webItem) return syncFailed(syncId, syncType, productId, "Product not found on Web Store");

    const updates: Record<string, any> = {};

    if (syncType === "price") {
      const source = await DynamoDBService.getItem<any>(config.DDB_TABLE_PRICING, key);
      if (source?.authoritativePrice === undefined) {
        return syncFailed(syncId, syncType, productId, "No authoritative price found in the Pricing system");
      }
      updates.webPrice = source.authoritativePrice;
    } else if (syncType === "inventory") {
      // webInventory is product-level: sum upstream stock across every SKU of the product.
      const skus = [...new Set([...(webItem.associatedSkus ?? []), ...(skuId ? [skuId] : [])])];
      if (skus.length === 0) return syncFailed(syncId, syncType, productId, "No SKUs associated with this product");

      const sources = await Promise.all(skus.map(id => DynamoDBService.getItem<any>(config.DDB_TABLE_INVENTORY, { skuId: id })));
      const found = sources.filter(Boolean);
      if (found.length === 0) return syncFailed(syncId, syncType, productId, `None of the SKUs (${skus.join(", ")}) exist in the Inventory system`);

      updates.webInventory = found.reduce((sum, item) => sum + (Number(item.upstreamInventory) || 0), 0);
    } else if (syncType === "pim") {
      const source = await DynamoDBService.getItem<any>(config.DDB_TABLE_PIM, key);
      if (!source) return syncFailed(syncId, syncType, productId, "Product not found in the PIM system");
      updates.productName = source.productName;
      updates.isPublished = source.isPublished;
      updates.imageStatus = source.imageStatus;
    } else {
      return syncFailed(syncId, syncType, productId, `Unknown syncType: ${syncType}`);
    }

    // Write only the synced fields (atomic SET), so concurrent syncs of
    // different systems for the same product cannot overwrite each other.
    updates.lastSyncedAt = new Date().toISOString();
    const updated = await DynamoDBService.updateFields<any>(config.DDB_TABLE_WEB, key, updates);
    if (!updated) return syncFailed(syncId, syncType, productId, "Web record update returned no item");

    // Re-derive sellability from the record as it is now.
    const priceOk = Number(updated.webPrice) > 0 || isGiftSku(productId);
    const inventoryOk = Number(updated.webInventory) > 0;
    const pimOk = updated.isPublished !== false && (updated.imageStatus === undefined || updated.imageStatus === "COMPLETE");

    const syncedReason = REASON_FOR_SYNC[syncType];
    const syncedSystemOk = syncType === "price" ? priceOk : syncType === "inventory" ? inventoryOk : pimOk;
    const reasons = new Set<string>(Array.isArray(updated.reason) ? updated.reason : []);
    if (syncedSystemOk) reasons.delete(syncedReason);
    else reasons.add(syncedReason);

    const status = reasons.size === 0 && priceOk && inventoryOk && pimOk ? "SELLABLE" : "NOT_SELLABLE";
    await DynamoDBService.updateFields(config.DDB_TABLE_WEB, key, { status, reason: [...reasons] });

    return {
      content: [{ type: "text", text: JSON.stringify({
        syncId,
        status: "SYNC_COMPLETE",
        syncType,
        productId,
        productStatus: status,
        remainingReasons: [...reasons],
        updatedFields: Object.keys(updates).filter(f => f !== "lastSyncedAt"),
        message: `Synchronized ${syncType} for ${productId}. Product is now ${status}. Call verifyWebState to confirm.`,
      })}]
    };
  } catch (err: any) {
    logger.error("SYNC_OPERATION_FAILED", err, { productId, syncType });
    return syncFailed(syncId, syncType, productId, `${err?.name ?? "Error"}: ${err?.message ?? String(err)}`);
  }
}

export const handler = createToolHandler(TOOL_METADATA.syncService, logic);
