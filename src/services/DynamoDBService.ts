import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { config } from "../config";
import { logger } from "../logger";

const client = new DynamoDBClient({ region: config.AWS_REGION });
const doc = DynamoDBDocumentClient.from(client);

export class DynamoDBService {
  /**
   * Retrieves a single item by its primary key.
   */
  static async getItem<T>(tableName: string, key: Record<string, any>): Promise<T | null> {
    try {
      const result = await doc.send(new GetCommand({
        TableName: tableName,
        Key: key
      }));
      return (result.Item as T) || null;
    } catch (error) {
      logger.error("DDB_GET_ITEM_FAILED", error, { tableName, key });
      throw error; // Propagate the real error (Throttling, etc.) to the caller
    }
  }

  /**
   * Puts an item into the table.
   */
  static async putItem(tableName: string, item: Record<string, any>): Promise<void> {
    try {
      await doc.send(new PutCommand({
        TableName: tableName,
        Item: item
      }));
    } catch (error) {
      logger.error("DDB_PUT_ITEM_FAILED", error, { tableName, productId: item.productId || item.skuId });
      throw error;
    }
  }

  /**
   * Atomically sets only the given attributes on an existing item and returns the
   * full item afterwards. Unlike get-then-put, concurrent updates to DIFFERENT
   * fields (e.g. a price sync and an inventory sync) cannot overwrite each other.
   */
  static async updateFields<T>(tableName: string, key: Record<string, any>, fields: Record<string, any>): Promise<T | null> {
    const entries = Object.entries(fields).filter(([, v]) => v !== undefined);
    if (entries.length === 0) return null;

    const names: Record<string, string> = {};
    const values: Record<string, any> = {};
    const sets = entries.map(([field, value], i) => {
      names[`#f${i}`] = field;
      values[`:v${i}`] = value;
      return `#f${i} = :v${i}`;
    });

    // Only update items that already exist (never create a partial record).
    const keyNames = Object.keys(key);
    keyNames.forEach((k, i) => { names[`#k${i}`] = k; });
    const condition = keyNames.map((_, i) => `attribute_exists(#k${i})`).join(" AND ");

    try {
      const result = await doc.send(new UpdateCommand({
        TableName: tableName,
        Key: key,
        UpdateExpression: `SET ${sets.join(", ")}`,
        ConditionExpression: condition,
        ExpressionAttributeNames: names,
        ExpressionAttributeValues: values,
        ReturnValues: "ALL_NEW",
      }));
      return (result.Attributes as T) ?? null;
    } catch (error) {
      logger.error("DDB_UPDATE_ITEM_FAILED", error, { tableName, key, fields: Object.keys(fields) });
      throw error;
    }
  }

  /**
   * Query items (useful for future GSI-based SKU lookup).
   */
  static async query<T>(tableName: string, params: any): Promise<T[]> {
    try {
      const result = await doc.send(new QueryCommand({
        TableName: tableName,
        ...params
      }));
      return (result.Items as T[]) || [];
    } catch (error) {
      logger.error("DDB_QUERY_FAILED", error, { tableName, params });
      throw error;
    }
  }
}
