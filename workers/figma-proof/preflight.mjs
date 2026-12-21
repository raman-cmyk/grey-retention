import { query } from '@anthropic-ai/claude-agent-sdk'
import { resolve } from 'node:path'
import { mkdir } from 'node:fs/promises'
export const endpoint = 'https://mcp.figma.com/mcp'
export function options(directory) {
  const env = Object.fromEntries(
    [
      'PATH',
      'HOME',
      'USER',
      'LOGNAME',
      'NODE_EXTRA_CA_CERTS',
      'HTTPS_PROXY',
      'HTTP_PROXY',
      'NO_PROXY'
    ]
      .filter((k) => process.env[k])
      .map((k) => [k, process.env[k]])
  )
  return {
    // Keep login and transport on the same pinned CLI. USER/LOGNAME above
    // select the existing macOS Keychain account; they are not provider keys.
    pathToClaudeCodeExecutable: resolve(
      'workers/figma-proof/node_modules/.bin/claude'
    ),
    cwd: directory,
    env: {
      ...Object.fromEntries(
        Object.keys(process.env).map((key) => [key, undefined])
      ),
      ...env,
      CLAUDE_CONFIG_DIR: resolve(directory, 'claude'),
      ENABLE_TOOL_SEARCH: 'false',
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      CLAUDE_CODE_DISABLE_CLAUDE_AI_MCP: '1'
    },
    settingSources: [],
    strictMcpConfig: true,
    mcpServers: { figma: { type: 'http', url: endpoint } },
    tools: [],
    allowedTools: [],
    persistSession: false,
    stderr: () => {}
  }
}
export async function discover(directory, queryFn = query) {
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), 30000)
  async function* empty() {
    await new Promise((resolve) =>
      controller.signal.addEventListener('abort', resolve, { once: true })
    )
  }
  const session = queryFn({
    prompt: empty(),
    options: { ...options(directory), abortController: controller }
  })
  try {
    let reconnected = false
    for (let i = 0; i < 100; i++) {
      const status = (await session.mcpServerStatus()).find(
        (s) => s.name === 'figma'
      )
      if (status?.status === 'needs-auth' && !reconnected) {
        reconnected = true
        await session.reconnectMcpServer('figma')
        continue
      }
      if (status && status.status !== 'pending')
        return {
          status: status.status,
          tools: (status.tools ?? []).map((t) => t.name),
          anthropicConfigured: !!process.env.ANTHROPIC_API_KEY,
          liveProofPassed: false
        }
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
    return { status: 'timeout', tools: [], liveProofPassed: false }
  } finally {
    clearTimeout(timer)
    controller.abort()
    session.close()
  }
}
if (process.argv[1] === new URL(import.meta.url).pathname)
  discover(resolve(process.env.FIGMA_PROOF_STATE_DIR ?? '.audit/figma-proof'))
    .then((v) => console.log(JSON.stringify(v)))
    .catch(() => {
      console.error('figma_preflight_failed')
      process.exitCode = 1
    })
