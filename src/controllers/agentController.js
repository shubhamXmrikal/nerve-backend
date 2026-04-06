/**
 * Agent Controller — SSE Streaming Endpoint
 * ==========================================
 * Handles POST /api/agent/query
 *
 * Uses Server-Sent Events (SSE) to stream the Claude Agent SDK response
 * back to the frontend in real-time. This prevents timeout issues on
 * long-running queries (some graph traversals + DB queries take 30-60s).
 *
 * SSE Event Types sent to frontend:
 *   - init        : MCP server connection status
 *   - thinking    : Claude's reasoning text
 *   - tool_start  : Tool call initiated (name + input)
 *   - tool_result : Tool call result (preview)
 *   - answer      : Final answer text (streamed in chunks)
 *   - done        : Stream complete with status
 *   - error       : Error occurred
 *
 * Request body: { question: string }
 * Response: text/event-stream (SSE)
 */

const { query } = require('@anthropic-ai/claude-agent-sdk');
const { buildSystemPrompt, getMcpServerPath } = require('../config/agentSystemPrompt');

/**
 * Send an SSE event to the response stream.
 * Format: "event: <type>\ndata: <json>\n\n"
 */
function sendSSE(res, eventType, data) {
  if (res.writableEnded) return;
  const json = JSON.stringify(data);
  res.write(`event: ${eventType}\ndata: ${json}\n\n`);
}

/**
 * POST /api/agent/query
 * Streams Agent SDK responses via SSE.
 */
async function queryAgent(req, res) {
  const { question } = req.body;

  if (!question || typeof question !== 'string' || question.trim() === '') {
    return res.status(400).json({ success: false, error: 'question is required' });
  }

  // ── Setup SSE headers ──
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',           // Disable nginx buffering if present
    'Access-Control-Allow-Origin': '*',   // CORS for SSE
  });

  // Send initial heartbeat so the client knows the connection is alive
  sendSSE(res, 'heartbeat', { timestamp: Date.now() });

  // ── Heartbeat interval to keep connection alive during long tool calls ──
  const heartbeatInterval = setInterval(() => {
    if (!res.writableEnded) {
      sendSSE(res, 'heartbeat', { timestamp: Date.now() });
    }
  }, 15000); // Every 15 seconds

  // ── Handle client disconnect ──
  // IMPORTANT: Listen on `res` (response), NOT `req` (request).
  // With POST + fetch(), req 'close' fires as soon as the request body is
  // fully sent — which is BEFORE the agent even starts. res 'close' fires
  // only when the SSE connection actually drops (browser tab closed, abort, etc.)
  let clientDisconnected = false;
  res.on('close', () => {
    clientDisconnected = true;
    clearInterval(heartbeatInterval);
    console.log('[Agent] Client disconnected (res close)');
  });

  const mcpServerPath = getMcpServerPath();

  console.log(`[Agent] Query: "${question.substring(0, 80)}${question.length > 80 ? '...' : ''}"`);
  console.log(`[Agent] MCP Server: ${mcpServerPath}`);

  try {
    const systemPrompt = buildSystemPrompt();
    let toolCallCount = 0;
    let finalAnswer = '';

    // ── Token usage accumulation ──
    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let cacheCreationTokens = 0;
    let cacheReadTokens = 0;

    for await (const message of query({
      prompt: question.trim(),
      options: {
        systemPrompt,
        mcpServers: {
          ibcrm: {
            command: 'python',
            args: [mcpServerPath]
          }
        },
        allowedTools: ['mcp__ibcrm__*'],
        permissionMode: 'bypassPermissions',
        maxTurns: 25
      }
    })) {
      // Stop processing if client disconnected
      if (clientDisconnected) {
        console.log('[Agent] Client disconnected, stopping agent loop');
        break;
      }

      // ── System init: MCP connection status ──
      if (message.type === 'system' && message.subtype === 'init') {
        const servers = (message.mcp_servers || [])
          .filter(s => s.name === 'ibcrm')
          .map(s => ({
            name: s.name,
            status: s.status,
            toolCount: s.tools?.length || 0
          }));
        sendSSE(res, 'init', { servers });
      }

      // ── Assistant messages: reasoning + tool calls ──
      if (message.type === 'assistant' && message.message?.content) {
        // Accumulate per-turn token usage
        const usage = message.message?.usage;
        if (usage) {
          totalInputTokens += usage.input_tokens || 0;
          totalOutputTokens += usage.output_tokens || 0;
          cacheCreationTokens += usage.cache_creation_input_tokens || 0;
          cacheReadTokens += usage.cache_read_input_tokens || 0;
        }

        for (const block of message.message.content) {
          if (clientDisconnected) break;

          // Claude's thinking/reasoning text
          if (block.type === 'text' && block.text) {
            sendSSE(res, 'thinking', { text: block.text });
            finalAnswer = block.text; // Last text block becomes the final answer
          }

          // Tool call initiated
          if (block.type === 'tool_use') {
            // Skip internal SDK tools
            if (block.name === 'ToolSearch') continue;

            toolCallCount++;
            const inputStr = JSON.stringify(block.input);
            sendSSE(res, 'tool_start', {
              id: block.id,
              name: block.name,
              // Clean up the tool name for display: mcp__ibcrm__search_graph → search_graph
              displayName: block.name.replace('mcp__ibcrm__', ''),
              input: block.input,
              inputPreview: inputStr.length > 300 ? inputStr.substring(0, 300) + '...' : inputStr,
              index: toolCallCount
            });
          }
        }
      }

      // ── Tool results ──
      if (message.type === 'tool_result') {
        const content = message.content || '';
        const raw = typeof content === 'string' ? content : JSON.stringify(content);
        sendSSE(res, 'tool_result', {
          id: message.tool_use_id,
          preview: raw.length > 500 ? raw.substring(0, 500) + '...' : raw,
          length: raw.length
        });
      }

      // ── Final result ──
      if (message.type === 'result') {
        // Merge final AgentOutput usage if available (authoritative totals)
        const finalUsage = message.usage;
        if (finalUsage) {
          totalInputTokens = finalUsage.input_tokens || totalInputTokens;
          totalOutputTokens = finalUsage.output_tokens || totalOutputTokens;
          cacheCreationTokens = finalUsage.cache_creation_input_tokens || cacheCreationTokens;
          cacheReadTokens = finalUsage.cache_read_input_tokens || cacheReadTokens;
        }

        sendSSE(res, 'done', {
          status: message.subtype,
          answer: message.result || finalAnswer,
          toolCallCount,
          tokenUsage: {
            inputTokens: totalInputTokens,
            outputTokens: totalOutputTokens,
            totalTokens: message.totalTokens || (totalInputTokens + totalOutputTokens),
            cacheCreationTokens,
            cacheReadTokens,
            durationMs: message.totalDurationMs || null,
          },
          error: message.subtype !== 'success' ? (message.error || 'Agent did not complete successfully') : undefined
        });
      }
    }
  } catch (err) {
    console.error('[Agent] Error:', err.message);
    sendSSE(res, 'error', {
      error: err.message,
      hint: err.message.includes('API key') ? 'Check ANTHROPIC_API_KEY in .env'
          : err.message.includes('python') ? 'Ensure Python is in PATH and mcp/pymssql are installed'
          : err.message.includes('ENOENT') ? `MCP server not found at: ${mcpServerPath}`
          : undefined
    });
  } finally {
    clearInterval(heartbeatInterval);
    if (!res.writableEnded) {
      res.end();
    }
  }
}

module.exports = { queryAgent };
