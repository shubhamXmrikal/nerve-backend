/**
 * IB-CRM Agent SDK Test Script
 * =============================
 * Tests the Claude Agent SDK with the IB-CRM MCP server + full SKILL.md knowledge.
 *
 * This is Phase 1: a standalone test to verify the full pipeline:
 *   Agent SDK → spawns MCP server (server.py) → Claude gets 17 CRM tools
 *   → SKILL.md provides domain expertise (graph schema, data model, query rules)
 *   → Reference docs provide architecture, call-flow, and table knowledge
 *   → Claude reasons about the question → calls tools → returns answer
 *
 * Knowledge sources injected into Claude's system prompt:
 *   1. SKILL.md          — 619 lines of CRM expertise, tool usage patterns, rules
 *   2. architecture.md   — Module structure, BL/DL rankings, cross-module navigation
 *   3. call-flow.md      — Call tagging lifecycle, SP parameters, status logic
 *   4. table-catalog.md  — Table schemas, column details, row counts
 *
 * Prerequisites:
 *   1. pip install mcp pymssql        (for the MCP server)
 *   2. npm install                     (in nerve-backend, SDK already in package.json)
 *   3. ANTHROPIC_API_KEY in .env       (you already have this)
 *   4. VPN connected                   (for live DB queries)
 *
 * Usage:
 *   cd nerve-backend
 *   node test_agent.js
 *   node test_agent.js "your custom question here"
 */

require('dotenv').config();

const { query } = require('@anthropic-ai/claude-agent-sdk');
const path = require('path');
const fs = require('fs');

// ── Configuration ─────────────────────────────────────────────
const PROJECT_ROOT = path.resolve(__dirname, '..');
const MCP_SERVER_PATH = path.join(PROJECT_ROOT, 'tools', 'mcp_server', 'server.py');
const SKILL_DIR = path.join(PROJECT_ROOT, 'ibcrm-knowledge');

// The question to ask — either from CLI arg or default test question
const userQuestion = process.argv[2] ||
  'What stored procedures does the CSComplaint page call? Trace the full dependency chain.';

// ── Load Knowledge Sources ────────────────────────────────────

/**
 * Loads a file and returns its content, or a fallback message if not found.
 * This ensures the agent still works even if a reference doc is missing.
 */
function loadFile(filePath, label) {
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    console.log(`  ✓ Loaded ${label} (${content.length.toLocaleString()} chars)`);
    return content;
  } catch (err) {
    console.warn(`  ⚠ Could not load ${label}: ${err.message}`);
    return `[${label} not available]`;
  }
}

function buildSystemPrompt() {
  console.log('Loading knowledge sources...');

  // 1. Core skill knowledge — the complete SKILL.md
  const skillMd = loadFile(
    path.join(SKILL_DIR, 'SKILL.md'),
    'SKILL.md'
  );

  // 2. Reference documents — architecture, call-flow, table catalog
  const architectureMd = loadFile(
    path.join(SKILL_DIR, 'references', 'architecture.md'),
    'architecture.md'
  );
  const callFlowMd = loadFile(
    path.join(SKILL_DIR, 'references', 'call-flow.md'),
    'call-flow.md'
  );
  const tableCatalogMd = loadFile(
    path.join(SKILL_DIR, 'references', 'table-catalog.md'),
    'table-catalog.md'
  );

  // NOTE: module_dump.json (3MB) is intentionally NOT loaded into the system prompt.
  // It's too large and would waste context. Claude can access it via the
  // read_reference MCP tool if needed for specific page lookups.

  console.log();

  // ── Assemble the system prompt ──
  // The structure:
  //   1. Role + environment context (tells Claude it has MCP tools, not file-based)
  //   2. Full SKILL.md (graph schema, tool descriptions, data source priority, rules)
  //   3. Reference docs (pre-loaded so Claude doesn't need to call read_reference for common knowledge)
  //   4. Agent-specific instructions (how to behave in this headless context)

  return `You are an IB-CRM (DishTV Inbound CRM) expert AI assistant powering a customer support copilot for DishTV call center agents.

## Your Environment

You are running via the Claude Agent SDK with the IB-CRM MCP server connected.
You have ALL 17 MCP tools available. Use them directly — no file paths, no scripts, no mounting.

Your MCP tools: search_graph, trace_page_chain, find_sp_users, list_page_sps, page_connections, find_bl_callers, list_inactive, top_stored_procedures, list_module_pages, graph_stats, read_reference, read_sp_definition, read_source_file, search_code, list_files, query_db, exec_sp.

## CRITICAL: Data Source Priority

For EVERY question, follow this order strictly:
1. **Graph first** (search_graph, trace_page_chain, find_sp_users, etc.) — for structural/dependency questions
2. **Reference docs** (already loaded below, or use read_reference) — for architecture/call-flow/table questions
3. **SP definitions** (read_sp_definition) — for understanding SP internals
4. **Source code** (read_source_file, search_code) — for page markup/code-behind details
5. **Live DB** (query_db, exec_sp) — for usage stats, subscriber lookups, trends
6. **Grep/search** — only as last resort

NEVER skip steps 1-2 and jump straight to source code or DB queries.

---

## Full Skill Knowledge

${skillMd}

---

## Reference: Architecture

${architectureMd}

---

## Reference: Call Flow Lifecycle

${callFlowMd}

---

## Reference: Table Catalog

${tableCatalogMd}

---

## Agent Behavior Rules

1. **Be specific** — always cite actual SP names, page names, table names, and BL/DL class names from the graph. Never guess.
2. **Use WITH (NOLOCK)** on every SELECT query sent to query_db.
3. **Don't query ChannelMaster directly** — use ChannelMaster_Log table instead.
4. **Don't query ServiceCRM database directly** — use SMSdth2003 views (ComplaintTRN, CallMessage) which proxy to it.
5. **Status codes in ComplaintTRN**: FW = forwarded, RO = resolved online, CL = closed, RS = resubmitted, CT = transferred.
6. **Node ID format in graph**: type:Label (e.g., page:CSComplaint, sp:usp_CustomerService_InsertComplaintDetails).
7. **Edge format**: uses from/to keys, NOT source/target.
8. **SP naming**: all user SPs start with usp_. System SPs (sp_) are blocked.
9. **When tracing dependency chains**, use trace_page_chain for the full 6-layer output. Don't manually walk edges.
10. **For subscriber lookups**, query SubscriberMaster by VCNo.
11. **For workflow rankings**, query ComplaintTRN joined with CallMessage grouped by category.
12. **Keep answers concise but thorough** — include the relevant SP chain, connection types (ZTConn, TESTCLUSTER, etc.), and any inactive/deprecated warnings.`;
}

// ── Main ──────────────────────────────────────────────────────
async function main() {
  console.log('╔══════════════════════════════════════════════════════════╗');
  console.log('║  IB-CRM Agent SDK Test (with full SKILL.md knowledge)   ║');
  console.log('╚══════════════════════════════════════════════════════════╝');
  console.log();

  // Build system prompt from knowledge files
  const systemPrompt = buildSystemPrompt();

  console.log(`System prompt: ${systemPrompt.length.toLocaleString()} chars`);
  console.log(`Question: ${userQuestion}`);
  console.log(`MCP Server: ${MCP_SERVER_PATH}`);
  console.log();
  console.log('─'.repeat(60));
  console.log();

  try {
    for await (const message of query({
      prompt: userQuestion,
      options: {
        systemPrompt: systemPrompt,
        mcpServers: {
          ibcrm: {
            command: 'python',
            args: [MCP_SERVER_PATH]
          }
        },
        allowedTools: [
          'mcp__ibcrm__*'     // All 17 IB-CRM MCP tools
        ],
        permissionMode: 'bypassPermissions',  // Headless — no approval prompts
        maxTurns: 20                           // Raised from 15 — complex questions may need more steps
      }
    })) {

      // ── System init: verify MCP connection ──
      if (message.type === 'system' && message.subtype === 'init') {
        const mcpServers = message.mcp_servers || [];
        for (const server of mcpServers) {
          const icon = server.status === 'connected' ? '✓' : '✗';
          // Only show connected servers or the ibcrm server
          if (server.status === 'connected' || server.name === 'ibcrm') {
            console.log(`MCP [${server.name}]: ${icon} ${server.status}`);
            if (server.tools) {
              console.log(`  Tools: ${server.tools.length}`);
            }
          }
        }
        console.log();
      }

      // ── Assistant messages: Claude's reasoning + tool calls ──
      if (message.type === 'assistant' && message.message?.content) {
        for (const block of message.message.content) {
          if (block.type === 'text' && block.text) {
            console.log(block.text);
          }
          if (block.type === 'tool_use') {
            // Skip ToolSearch (internal SDK tool) for cleaner output
            if (block.name === 'ToolSearch') continue;
            console.log(`\n  🔧 Tool: ${block.name}`);
            const inputStr = JSON.stringify(block.input);
            if (inputStr.length > 150) {
              console.log(`     Input: ${inputStr.substring(0, 150)}...`);
            } else {
              console.log(`     Input: ${inputStr}`);
            }
          }
        }
      }

      // ── Tool results (compact preview) ──
      if (message.type === 'tool_result') {
        const content = message.content || '';
        const raw = typeof content === 'string' ? content : JSON.stringify(content);
        const preview = raw.substring(0, 200);
        console.log(`  ← ${preview}${raw.length > 200 ? '...' : ''}`);
        console.log();
      }

      // ── Final result ──
      if (message.type === 'result') {
        console.log();
        console.log('═'.repeat(60));
        console.log(`Status: ${message.subtype}`);
        if (message.result) {
          console.log();
          console.log(message.result);
        }
        if (message.subtype !== 'success') {
          console.error('\n⚠ Agent did not complete successfully.');
          if (message.error) console.error('Error:', message.error);
        }
      }
    }
  } catch (err) {
    console.error('\n✗ Agent SDK Error:', err.message);
    if (err.message.includes('API key') || err.message.includes('401')) {
      console.error('\n  → Make sure ANTHROPIC_API_KEY is set correctly in .env');
    }
    if (err.message.includes('python') || err.message.includes('spawn')) {
      console.error('\n  → Make sure Python is in your PATH and "pip install mcp pymssql" has been run');
    }
    if (err.message.includes('ENOENT')) {
      console.error(`\n  → MCP server not found at: ${MCP_SERVER_PATH}`);
    }
    process.exit(1);
  }
}

main();
