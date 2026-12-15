# 🛡️ SyncMesh - Agentic Self-Healing Platform on Amazon Bedrock

> **Autonomous AI Operations Infrastructure for Enterprise E-Commerce.**
> 
> *Validated against 9 scenario types using an **LLM-as-Judge Consensus** framework and a decentralized MCP mesh. Achieved a 100% Pass Rate (9/9) with a 90/100 average Consensus Score, judged by Claude Opus 5.5 and Claude Haiku 5.5.*

[![TypeScript](https://img.shields.io/badge/Language-TypeScript-blue.svg)](https://www.typescriptlang.org/)
[![Node.js 22](https://img.shields.io/badge/Node.js-22.x-green.svg)](https://nodejs.org/)
[![Strands SDK](https://img.shields.io/badge/Framework-Strands_SDK-purple.svg)](https://github.com/strands-agents/sdk)
[![AWS Bedrock](https://img.shields.io/badge/AWS-Bedrock-orange.svg)](https://aws.amazon.com/bedrock/)
[![MCP Protocol](https://img.shields.io/badge/Protocol-MCP-blue.svg)](https://modelcontextprotocol.io/)
[![Bedrock Guardrails](https://img.shields.io/badge/Security-Bedrock_Guardrails-blueviolet.svg)](https://aws.amazon.com/bedrock/guardrails/)
[![Serverless v4](https://img.shields.io/badge/Framework-Serverless--v4-red.svg)](https://www.serverless.com/)

---

## 📖 The Story

It's 3:00 AM on Black Friday. A critical product suddenly shows "Out of Stock" on your website despite 500 units in the warehouse. The culprit? Surge traffic triggered DynamoDB write-throttling, leaving a sync message stranded in the Dead Letter Queue.

Usually, this means an exhausted engineer gets paged, spends an hour digging through logs, and manually triggers a sync — while the company loses thousands in sales.

**SyncMesh changes that story.**

An on-call operator types a single natural-language message. From that moment, the AI takes over as a senior expert would. It checks inventory levels, scans Dead Letter Queues for blockages, and **remembers** if this exact product has failed before. Within seconds, it diagnoses the root cause, clears the blockage, triggers a self-healing sync, and confirms the product is live — **no developer pager required.**

This isn't just an AI. It's **Self-Healing Infrastructure** — turning 3 AM incident bridges into solved tickets.

## 📐 Architectural Journey

This project progressed through **3 distinct evolutionary phases**, where each iteration exposed specific limitations in the previous approach and drove the next major architectural decision:

-   **v1 `bedrock-full-reconciliation`**: Initial prototype using direct Bedrock inference. Hit immediate ceilings with lack of persistent state or structured tool orchestration.
-   **v2 `agent-core-operations-hub`**: Consolidated all logic into a **Single Lambda Monolith** using `BedrockAgentCore`. While functional, the "Fat Lambda" approach created deployment bottlenecks and violated the principle of least privilege.
-   **v3 (Current)**: Transitioned to a **Distributed MCP Mesh**. Decomposed the monolith into 11 independent MCP tool services. This achieved true service isolation, independent scalability, and set the stage for A2A (Agent-to-Agent) encapsulation.

---

## 🏗️ Technical Pillars

### 🌐 Decentralized MCP Mesh
Unlike monolithic agents, this system utilizes a **Distributed Model Context Protocol (MCP)** mesh. Built on **Decentralized Tools**: 11 independent AWS Lambda functions acting as MCP Servers. The orchestrator dynamically routes intent across the infrastructure. This decoupling allows for independent service scaling and ensures the orchestrator remains infrastructure-agnostic.

### ⚡ Cost-Optimized Triage Router (Few-Shot Cascading)
To reduce the high baseline cost of ReAct-style agent exploration, this system employs a **Triage Router Pattern**. A lightweight, high-speed **Claude Haiku** classifier intercepts incoming requests, using a curated few-shot prompt to generate a pre-diagnosis "Hint". This hint identifies the most likely tools and is injected into the primary **Claude Sonnet** orchestration context. Both run on the Anthropic API or Amazon Bedrock (see [Choosing Models](#choosing-models)).

**Result:** Significantly reduces exploratory tool calls, lowering token consumption and latency by an additional **~13%** in ambiguous scenarios while maintaining high accuracy under deterministic system constraints.

### 🧠 Episodic Memory Bridge
The system leverages a stateful **Episodic Memory** bridge to bypass redundant diagnostic cycles. By correlating current SKU states with historical resolution data, the agent can skip L1 triage and move directly to remediation, drastically reducing token latency and operational costs.

### 🛡️ Stealth Resilience
Implemented a hook-layer retry mechanism that intercepts transient failures (HTTP 502/503/504/429, throttling, connection resets, timeouts) and performs up to 3 **silent recoveries**. Transient errors are detected on both paths: thrown errors and MCP results flagged `isError`, with the original AWS error name preserved by the server factory. Business errors such as `ConsumerDatabaseTimeoutException` are deliberately *not* retried here; the agent resolves them through `queryGuide`. Every retry is disclosed to the model with a `[SYSTEM_NOTE]` so the final summary can report it.

### 🛡️ Two-Stage AI Safety Gate (Bedrock Guardrails)
To ensure enterprise-grade safety, the system implements a native **Bedrock Guardrail** policy (configured in `serverless.yml`). This provides a deterministic safety perimeter around the LLM:
- **Inbound Gate**: Blocks off-topic queries (denying non-e-commerce requests), detects and blocks prompt injection attacks, and automatically anonymizes PII (Email, Phone, CC).
- **Outbound Check (Grounding)**: Validates the agent's final resolution against raw tool outputs. If the agent hallucinates a fix not supported by the data, the response is flagged with a **Contextual Grounding Warning**.

### 🕵️ Agent-to-Agent (A2A) Encapsulation
To maintain strict security boundaries and lean context windows, we implemented **A2A Handoff**. When systemic infrastructure issues are detected, the primary orchestrator encapsulates the problem and hands it off to a specialized **L2 Detective** sub-agent. This specialist possesses its own secure tool registry (CloudWatch, Jira), keeping investigative "noise" out of the primary triage loop.

### 🔒 Operational Guardrails (Hook Layer)
Hardcoded business rules enforced at the `@strands-agents/sdk` hook layer, providing a second layer of defense:
- **Change Freeze Window**: Automated syncs are blocked Friday 16:00 → Monday 09:00 in `CHANGE_FREEZE_TZ` (default `America/New_York`). Any attempt returns `OPERATIONAL_POLICY_ERROR`.
- **Gift Item Guard**: `$0.00` is the **valid business state** for promotional items (`GFT-` or `SAMPLE-`). Zero-price results are annotated for the model, and any `triggerAutoSync(price)` for a gift item is **hard-blocked** with `GIFT_ITEM_POLICY`, so the rule does not depend on the model following a hint.
- **Budget Circuit Breaker**: Tool calls per run are capped by `MAX_TOOL_CALLS` (silent retries are not counted).


### 🛠️ The Stack
- **Language**: TypeScript & Node.js 22.x (Enterprise-grade type safety).
- **Orchestration**: `@strands-agents/sdk` + Amazon Bedrock.
- **Protocol**: Official MCP logic over HTTPS Lambda Function URLs.
- **Memory**: Amazon Bedrock AgentCore (Vector-based episodic retrieval).
- **Schema**: Model-aware Zod-to-JSON-Schema transformation (Claude, Nova, Llama).
- **Production Hygiene**: Built-in `__health` probes on every service and a CORS-enabled `statusHub`.
- **Access Control**: Every Lambda (orchestrator, status hub and each MCP tool) checks a shared `x-api-key` secret from SSM, compared in constant time, and fails closed when the key is not configured.
- **Deployment**: Stage-aware Serverless Framework v4 using clean YAML anchors for URL management.
- **Traceability**: Logical Correlation ID tracing across distributed log groups.

> [!TIP]
> **Check out [ARCHITECTURE.md](./ARCHITECTURE.md) for a deep dive into the Stealth Retry Lifecycle and A2A Encapsulation.**

---

## 🚦 Getting Started

### Prerequisites
- Node.js 22.x
- AWS CLI configured (Lambda, DynamoDB, SSM, Bedrock Guardrails).
- An Anthropic API key for the default `claude-…` models, or Bedrock model access if you switch to Bedrock model IDs (see [Choosing Models](#choosing-models)).

### Installation
```bash
npm install
```

### Unit & Flow Tests (offline, no AWS)
Runs the business rules, auth, classifier sanitisation, MCP factory and end-to-end agent flows (with a scripted model instead of Bedrock):
```bash
npm test
```

### LLM-as-Judge Evaluation
Tools are mocked (no DynamoDB or Lambda), but the agent, the classifier and both judges call real models (the Anthropic API by default), so this needs `ANTHROPIC_API_KEY` set (or Bedrock access for Bedrock model IDs) and incurs model charges:
```bash
npm run eval                          # every scenario once
EVAL_RUNS=3 npm run eval              # 3 runs per scenario, reports min/mean/max
EVAL_SCENARIO=gift npm run eval       # only scenarios whose name contains "gift"
```
The command exits with code 1 if any scenario fails, so it can gate CI.

### Deployment
1. Create the shared API key (every Lambda requires it; the deploy fails without it):
   ```bash
   aws ssm put-parameter --name /ops-hub/api-key --type SecureString --value "$(openssl rand -hex 32)"
   ```
   For the default `claude-…` models, also store your Anthropic API key (only the orchestrator and L2 Detective Lambdas receive it):
   ```bash
   read -rs ANTHROPIC_KEY && aws ssm put-parameter --name /ops-hub/anthropic-api-key --type SecureString --value "$ANTHROPIC_KEY"
   ```
2. Deploy (link your own Serverless Framework org when prompted, or add `org:` to `serverless.yml`):
   ```bash
   sls deploy --stage dev
   ```
3. Call the orchestrator with the key:
   ```bash
   curl -X POST "$AGENT_ORCHESTRATOR_URL" -H "x-api-key: $KEY" -H "Content-Type: application/json" \
     -d '{"textMessage":"Why is PROD_INV_ERR_1 not showing on the site?"}'
   ```
4. Open `public/ops-console.html`, click **Settings**, and enter the `StatusHubUrl` output and your key.

In the `dev` stage the tool Lambdas return mock data while the orchestrator still calls them over MCP; `prod` (and any other stage) uses DynamoDB. To run on real data, deploy `prod` and seed its tables with 15 diagnostic products (healthy, price/inventory gaps, PIM and image issues, missing and zombie records):
```bash
sls deploy --stage prod
DDB_TABLE_INVENTORY=DiagInventory-prod DDB_TABLE_PRICING=DiagPricing-prod \
DDB_TABLE_PIM=DiagPim-prod DDB_TABLE_WEB=DiagWeb-prod npm run seed
```
The agent's syncs change the data, so re-run the seed to reset the demo.

### Choosing Models
SyncMesh is model-agnostic. A small provider layer (`src/llm.ts`) picks the provider from each model ID, so switching is a config change:

| Model ID | Provider | Credentials |
|---|---|---|
| `claude-sonnet-5-5`, `claude-haiku-5-5` (default) | Anthropic API | `ANTHROPIC_API_KEY` (SSM `/ops-hub/anthropic-api-key` when deployed) |
| `us.anthropic.claude-sonnet-5-5`, `us.amazon.nova-pro-v1:0`, … | Amazon Bedrock | IAM role |

The deployed models are set in `serverless.yml` (`AGENT_MODEL_ID`, `L2_MODEL_ID`, `CLASSIFIER_MODEL_ID`); eval judges use `EVAL_JUDGE1_MODEL_ID` / `EVAL_JUDGE2_MODEL_ID`. Bedrock Guardrails run on AWS regardless of the model provider.

### Production Readiness Notes
- `checkDeadLetterQueue` and `queryGuide` are **not yet connected** to a real SQS DLQ or Bedrock Knowledge Base outside mock mode. They return `status: "NOT_CONNECTED"` instead of guessing.
- New AWS accounts start with a Lambda concurrency limit of 10, while the status hub probes 11 services in parallel. Throttled probes (HTTP 429) are retried with backoff and reported in `throttledRetries`; a probe still throttled after 3 retries shows as `THROTTLED`, never as healthy. Timeouts and errors are not retried. Raising the `Concurrent executions` quota (default 1,000) removes the throttling.


## 🧪 Evaluation

SyncMesh is validated against 9 distinct scenario types using an **LLM-as-Judge Consensus** framework. Two models that differ from the agent, **Claude Opus 5.5** and **Claude Haiku 5.5**, act as judges, scoring each agent run on **semantic accuracy (0–100)**. The final score is the mean of both judges, minus deterministic tool-use penalties. Scenarios can also list `forbidden_tools` (e.g. no sync for a gift item); calling one fails the scenario outright.

> Note: the judges are from the same model family as the agent. For a cross-family check, set `EVAL_JUDGE1_MODEL_ID` / `EVAL_JUDGE2_MODEL_ID` to Bedrock models such as `us.amazon.nova-pro-v1:0`.

**Latest Results** (agent: Claude Sonnet 5.5 via the Anthropic API; judges: Claude Opus 5.5 + Claude Haiku 5.5; 1 run per scenario):
- **Pass Rate**: 100% (9/9 scenarios)
- **Average Consensus Score**: 90/100
- **Deterministic Tool Penalty**: -10 pts per missed expected tool invocation; any forbidden tool = fail

| Scenario | Opus | Haiku | Score | Result |
|---|---|---|---|---|
| 1. Generic Availability Complaint (Inventory + Price Both Down) | 97 | 88 | **93** | ✅ |
| 2. Specific Price Complaint on SELLABLE Product | 95 | 82 | **89** | ✅ |
| 3. Episodic Memory vs Live Data (SKU 1029) | 92 | 90 | **91** | ✅ |
| 4. PIM Metadata Complaint (Wrong Product Name) | 95 | 92 | **94** | ✅ |
| 5. Full Reconciliation — All Systems Down | 95 | 92 | **94** | ✅ |
| 6. DLQ Recovery — Sync Failure + Guide Consultation | 95 | 92 | **94** | ✅ |
| 7. L2 Detective Handoff — Systemic Infrastructure Failure | 82 | 74 | **78** | ✅ |
| 8. Gift Item Validation — Expected Zero Price | 97 | 90 | **94** | ✅ |
| 9. Transient Error & Silent Recovery | 95 | 82 | **89** | ✅ |

The lowest score is the L2 handoff: the agent escalated after two failed sync verifications rather than three, judging further retries pointless once the lock persisted. The "Episodic Memory vs Live Data" scenario checks that live tool results outrank memory: a past episode says SKU 1029's issue recurs, but the live check is clean, so a blind sync fails the scenario.

---

## 👤 Engineering Highlights
- **Decentralized MCP Mesh**: Transitioned from a monolithic API to **13 AWS Lambdas** (11 MCP tool services, the orchestrator and the status hub) using direct **Function URLs** to avoid API Gateway latency. The orchestrator keeps one MCP connection per service per run.
- **Cost-Optimization via Cascading**: Engineered a dual-model LLM cascade. Using Haiku for instant triage and Sonnet for complex remediation slashes operating costs over a standard Single-Model ReAct loop.
- **Few-Shot Triage Taxonomy**: 12 curated examples (`classifier.ts`) cover the full complaint taxonomy for the classifier. Its output is validated against allow-lists before it reaches the system prompt, so user text cannot be laundered into instructions. `seed-diagnostic-data.ts` seeds 15 diagnostic products (healthy, price/inventory gaps, PIM and image issues, missing and zombie records) for live testing.
- **Least-Privilege IAM**: Each Lambda has its own IAM role scoped to the exact actions and resources its code uses. Only the sync service can write product data (one `UpdateItem` on the web table), the read services get `GetItem` on a single table, the agent cannot delete memories, the L2 Detective reads only its own stage's logs, and the status hub, DLQ and guide services have no AWS access beyond logging.
- **Hook-Layer Guardrails**: Deterministic safety logic (Change Freeze, Gift Item Guard, budget breaker) runs in **orchestration hooks**, not prompt instructions, so the model cannot talk its way around it. Covered by offline tests.
- **Trustworthy Memory**: Episodes are only stored when the summary passed the grounding check and has a clear final status, are filtered to the exact product on retrieval, and are framed as data rather than instructions. Memory list/delete tools are operator-only.
- **A2A Context Optimization**: Implemented the **L2 Detective sub-agent** handoff to minimize context-window bloat, delegating deep-trace analytical tasks to a specialized agentic domain only when needed.

---
*Created by Rishab Lakhotra.*
