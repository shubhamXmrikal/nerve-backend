/**
 * Agent System Prompt Builder
 * ===========================
 * Loads SKILL.md + reference docs from ibcrm-knowledge/ and assembles
 * the full system prompt for the Claude Agent SDK.
 *
 * This is the "brain" of the agent — everything Claude knows about
 * the IB-CRM system comes from these files.
 */

const fs = require('fs');
const path = require('path');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..');
const SKILL_DIR = path.join(PROJECT_ROOT, 'ibcrm-knowledge');

/**
 * Load a file's content. Returns empty string with warning if not found.
 */
function loadFile(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf-8');
  } catch (err) {
    console.warn(`[Agent] ⚠ Could not load: ${filePath} — ${err.message}`);
    return '';
  }
}

/**
 * Build the complete system prompt from SKILL.md + reference docs.
 * Cached after first load — files don't change at runtime.
 */
let _cachedPrompt = null;

function buildSystemPrompt() {
  if (_cachedPrompt) return _cachedPrompt;

  const skillMd = loadFile(path.join(SKILL_DIR, 'SKILL.md'));
  const architectureMd = loadFile(path.join(SKILL_DIR, 'references', 'architecture.md'));
  const callFlowMd = loadFile(path.join(SKILL_DIR, 'references', 'call-flow.md'));
  const tableCatalogMd = loadFile(path.join(SKILL_DIR, 'references', 'table-catalog.md'));

  const loaded = [
    skillMd && 'SKILL.md',
    architectureMd && 'architecture.md',
    callFlowMd && 'call-flow.md',
    tableCatalogMd && 'table-catalog.md',
  ].filter(Boolean);

  console.log(`[Agent] Loaded knowledge: ${loaded.join(', ')} (${(skillMd.length + architectureMd.length + callFlowMd.length + tableCatalogMd.length).toLocaleString()} chars total)`);

  _cachedPrompt = `You are an IB-CRM (DishTV Inbound CRM) expert AI assistant powering a customer support copilot for DishTV call center agents.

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

## Response Formatting

Format your responses with clear markdown:
- Use **bold** for important names (SP names, page names, table names)
- Use \`inline code\` for technical identifiers
- Use tables for structured comparisons
- Use headings (##, ###) to organize long answers
- Use code blocks for SQL queries, dependency chains, and call flows
- Keep answers thorough but scannable — call center agents need quick answers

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

  return _cachedPrompt;
}

/**
 * Get the MCP server path for the IB-CRM server.
 */
function getMcpServerPath() {
  return path.join(PROJECT_ROOT, 'tools', 'mcp_server', 'server.py');
}

module.exports = { buildSystemPrompt, getMcpServerPath };
