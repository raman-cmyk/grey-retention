import { checkedRequest } from './policy.mjs'
export function register(on) {
  on('session.start', async ($, event, next) => {
    await $.command.register({
      name: 'gros-figma-tools',
      description: 'Inspect Figma MCP tool schemas without a model call'
    })
    await $.command.register({
      name: 'gros-figma-call',
      description:
        'Run one operator-prepared Figma proof request without a model call'
    })
    return next(event)
  })
  on('model.complete', async () => ({
    deny: 'The deterministic Figma proof never calls a model.'
  }))
  on('command.run', { command: 'gros-figma-tools' }, async ($) => {
    const tools = (await $.tool.list()).filter((t) =>
      t.name.startsWith('mcp__figma__')
    )
    await $.fs.write('tool-schemas.json', JSON.stringify(tools))
    return {
      text: JSON.stringify({ toolCount: tools.length }),
      isTextDisplayOnly: true,
      exitCode: 0
    }
  })
  on('command.run', { command: 'gros-figma-call' }, async ($) => {
    try {
      const request = JSON.parse(await $.fs.read('request.json'))
      checkedRequest(request, JSON.parse(await $.fs.read('binding.json')))
      const result = await $.mcp.call('figma', request.tool, request.args)
      await $.fs.write('response.json', JSON.stringify(result))
      return {
        text: JSON.stringify({ tool: request.tool, isError: !!result.isError }),
        isTextDisplayOnly: true,
        exitCode: result.isError ? 1 : 0
      }
    } catch (error) {
      await $.fs.write(
        'command-error.json',
        JSON.stringify({ error: String(error) })
      )
      return {
        text: 'Figma proof command failed; inspect private diagnostics.',
        isTextDisplayOnly: true,
        exitCode: 1
      }
    }
  })
}
