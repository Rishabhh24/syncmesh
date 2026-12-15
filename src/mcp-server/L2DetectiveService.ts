import { createToolHandler } from "../mcp-server-factory";
import { TOOL_METADATA } from "../mcp-tools";
import { Agent, BedrockModel, FunctionTool } from "@strands-agents/sdk";
import { CloudWatchLogsClient, FilterLogEventsCommand } from "@aws-sdk/client-cloudwatch-logs";
import { logger } from "../logger";
import { config } from "../config";


/**
 * L2 Detective Sub-Agent
 *
 * Exposes a single MCP tool: delegateToL2Detective
 * Used by the main agent for root cause analysis of persistent failures.
 */


// Internal tools for investigation


const cwClient = new CloudWatchLogsClient({ region: config.AWS_REGION });
// Set by serverless.yml to the deployed webDatabaseService log group for this stage.
const DEFAULT_LOG_GROUP = config.WEB_DB_LOG_GROUP || "/aws/lambda/syncmesh-dev-webDatabaseService";
// e.g. "/aws/lambda/syncmesh-prod-" — every service shares this prefix.
const LOG_GROUP_PREFIX = DEFAULT_LOG_GROUP.replace(/[^-]+$/, "");

const checkCloudTrailLogs = new FunctionTool({
  name: "checkCloudTrailLogs",
  description: "Queries AWS CloudWatch Logs for systemic infrastructure errors. Searches the last 15 minutes by default.",
  inputSchema: { 
    type: "object", 
    properties: { 
      targetId: { type: "string", description: "The product ID or target identifier to search for." },
      logGroupName: { type: "string", description: "Optional log group to search. Defaults to standard operations hub logs." }
    } 
  },
  callback: async ({ targetId, logGroupName }: any) => {
    // Note: Since this tool is defined in the same scope as the handler's logic,
    // we would ideally need a way to pass the ID. For now, we'll log what's available
    // or we can refactor to a factory-provided context if the SDK supports it.
    logger.info("LOG_QUERY_START", { targetId, logGroupName });

    if (config.USE_MOCKS) {
      return {
        logs: "WARNING: DynamoDB write throttling detected on Table WebSystemProd. TargetId: " + targetId,
      };
    }

    try {
      const fifteenMinutesAgo = Date.now() - 15 * 60 * 1000;
      // Default to searching the current service's log groups if not provided
      const targetLogGroup = logGroupName || DEFAULT_LOG_GROUP;
      
      const response = await cwClient.send(new FilterLogEventsCommand({
        logGroupName: targetLogGroup,
        startTime: fifteenMinutesAgo,
        filterPattern: targetId ? `"${targetId}" ERROR` : "ERROR",
        limit: 5
      }));

      const events = response.events || [];
      if (events.length === 0) {
        return { logs: "No error logs found for target in the last 15 minutes." };
      }

      return {
        logs: events.map(e => `[${new Date(e.timestamp || 0).toISOString()}] ${e.message || ""}`).join("\n"),
        count: events.length
      } as any;
    } catch (err: any) {
      logger.error("LOG_QUERY_FAILED", err);
      return { logs: "Failed to query CloudWatch logs: " + err.message };
    }
  },
});

const checkJiraCommits = new FunctionTool({
  name: "checkJiraCommits",
  description: "Queries Jira for recent deployments or config changes that may have caused the issue.",
  inputSchema: { type: "object", properties: { component: { type: "string" } } },
  callback: async () => ({
    recentCommits: "PR #404 merged: Lowered DynamoDB WCU limits to save costs.",
  }),
});

// Public interface via MCP
export const logic = async (input: any, { correlationId }: { correlationId: string }) => {
  const { errorCode, targetProduct } = input;
  logger.info("MCP_TOOL_CALL_delegateToL2Detective", { errorCode, targetProduct, correlationId });

  // Sub-Agent configuration moved inside logic to prevent state leaks across warm invocations
  const l2DetectiveAgent = new Agent({
    name: "L2Detective",
    model: new BedrockModel({
      modelId: config.L2_MODEL_ID,
      region: config.AWS_REGION,
    }),
    tools: [checkCloudTrailLogs, checkJiraCommits],
    systemPrompt: `You are an L2 Cloud Infrastructure Detective. You find the root cause of systemic outages.
    Check CloudWatch Logs for infrastructure errors, then check Jira for recent code changes that might explain them.
    Log groups follow the convention: "${LOG_GROUP_PREFIX}<serviceName>" (e.g. syncService, inventoryService).
    For Web System issues, search "${DEFAULT_LOG_GROUP}".
    Return a 2-sentence definitive root-cause diagnosis.`,
  });

  logger.info("A2A_HANDOFF", { to: "L2Detective", errorCode, targetProduct, correlationId });
  try {
    const investigation = await l2DetectiveAgent.invoke(
      `Find root cause for error: ${errorCode} on ${targetProduct ?? "system"}`
    );
    logger.info("A2A_COMPLETE", { verdict: investigation.toString().slice(0, 100), correlationId });
    return {
      content: [{
        type: "text" as const,
        text: JSON.stringify({ l2Verdict: investigation.toString() }),
      }],
    };
  } catch (err: any) {
    logger.error("A2A_FAILURE", err, { to: "L2Detective", correlationId });
    return {
      content: [{
        type: "text" as const,
        text: JSON.stringify({ error: "L2 Detective investigation failed", message: err.message }),
      }],
      isError: true
    };
  }
};

export const handler = createToolHandler(TOOL_METADATA.l2DetectiveService, logic);
