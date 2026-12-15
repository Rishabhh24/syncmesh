import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { logger } from "../logger";
import { config } from "../config";
import { checkApiKey, getHeader } from "../auth";

const PROBE_TIMEOUT_MS = 5000;
// Throttled probes (HTTP 429) are retried. A new AWS account allows only 10 concurrent
// Lambda executions, and the hub fans out 11 probes at once, so one or two can be
// throttled even when every service is healthy. Timeouts and other errors are not retried.
const THROTTLE_RETRY_DELAYS_MS = [250, 600, 1200];

export interface ProbeResult {
  url: string;
  name: string;
  status: "HEALTHY" | "UNHEALTHY" | "TIMEOUT" | "DOWN" | "THROTTLED";
  latencyMs: number;
  version?: string;
  error?: string;
  throttledRetries?: number;
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Probes one MCP server's __health tool, retrying only when the call was throttled. */
export async function probeService(
  serviceName: string,
  url: string,
  correlationId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ProbeResult> {
  const start = Date.now();
  let throttledRetries = 0;

  for (let attempt = 0; ; attempt++) {
    const controller = new AbortController();
    const probeTimer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
    try {
      const response = await fetchImpl(url, {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/json, text/event-stream",
          "x-correlation-id": correlationId,
          ...(config.INTERNAL_KEY ? { "x-api-key": config.INTERNAL_KEY } : {}),
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "probe-" + start,
          method: "tools/call",
          params: { name: "__health", arguments: {} }
        })
      });
      clearTimeout(probeTimer);

      if (response.status === 429) {
        if (attempt < THROTTLE_RETRY_DELAYS_MS.length) {
          throttledRetries++;
          await sleep(THROTTLE_RETRY_DELAYS_MS[attempt] + Math.floor(Math.random() * 100));
          continue;
        }
        return {
          url, name: serviceName, status: "THROTTLED", latencyMs: Date.now() - start, throttledRetries,
          error: `Still throttled (HTTP 429) after ${throttledRetries} retries: raise the account's Lambda concurrency limit`,
        };
      }

      const data = await response.json().catch(() => null) as any;
      return {
        url,
        name: data?.result?.metadata?.lambda || serviceName,
        status: response.ok && !data?.error ? "HEALTHY" : "UNHEALTHY",
        latencyMs: Date.now() - start,
        version: data?.result?.metadata?.version || "unknown",
        ...(throttledRetries ? { throttledRetries } : {}),
      };
    } catch (err: any) {
      clearTimeout(probeTimer);
      const isTimeout = err.name === "AbortError";
      return {
        url,
        name: serviceName,
        status: isTimeout ? "TIMEOUT" : "DOWN",
        latencyMs: Date.now() - start,
        error: isTimeout ? `Probe timed out after ${PROBE_TIMEOUT_MS}ms` : err.message,
        ...(throttledRetries ? { throttledRetries } : {}),
      };
    }
  }
}

/**
 * Operations Status Hub
 * Probes all MCP servers in parallel and returns their health status.
 */
export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> => {
  // Security Layer: SSM-backed shared secret (fails closed when misconfigured)
  const auth = checkApiKey(event.headers);
  if (!auth.ok) {
    return {
      statusCode: auth.statusCode,
      headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
      body: JSON.stringify({ error: auth.error, message: auth.message }),
    };
  }

  const correlationId = getHeader(event.headers, "x-correlation-id") || `hub-${Date.now()}`;
  // Use the already-parsed config Map — env value is "key:https://..." pairs, not bare URLs
  const mcpUrls = [...config.MCP_SERVER_URLS.entries()];

  logger.info("STATUS_HUB_PROBE_START", { serverCount: mcpUrls.length, correlationId });

  const results = await Promise.all(
    mcpUrls.map(([serviceName, url]) => probeService(serviceName, url, correlationId))
  );

  const retried = results.filter(r => r.throttledRetries).length;
  if (retried) logger.warn("STATUS_HUB_PROBES_THROTTLED", undefined, { retried, correlationId });

  return {
    statusCode: 200,
    headers: { 
      "Content-Type": "application/json",
      // SECURITY_NOTE: Wildcard CORS is used to allow the internal operations dashboard (potentially running on various local/hosted origins) 
      // to call the status hub. Exposure is mitigated by the mandatory INTERNAL_KEY check at the start of this handler.
      "Access-Control-Allow-Origin": "*" 
    },
    body: JSON.stringify({
      timestamp: new Date().toISOString(),
      systemStatus: results.every(r => r.status === "HEALTHY") ? "OPERATIONAL" : results.some(r => r.status === "HEALTHY") ? "DEGRADED" : "DOWN",
      nodes: results
    })
  };
};
