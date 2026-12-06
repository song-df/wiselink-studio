// Harness saves full messages before calling Studio's loopback gateway.
// Only project the outgoing history, leaving the active tool exchange intact.
const historyThreshold = 48 * 1024
const minimumPreview = 512
const detailBudget = 16 * 1024
const maximumPreview = 3072
const excerptTools = new Set(['read', 'grep', 'glob', 'bash', 'pwsh'])

function isUserInput(message) {
  if (message?.role !== 'user') return false
  const content = message.content
  if (Array.isArray(content) && content.length > 1 && content[0]?.text === 'Attached image(s) from tool result:' &&
      content.slice(1).every(block => block?.type === 'image_url')) return false
  const parts = typeof content === 'string' ? [content] :
    Array.isArray(content) && content.every(block => block?.type === 'text' && typeof block.text === 'string')
      ? content.map(block => block.text) : null
  if (!parts) return true
  const text = parts.join('\n').trim()
  // Harness reminders can arrive between tool calls without starting a new turn.
  return !(text.startsWith('<system-reminder>\n') && text.endsWith('\n</system-reminder>'))
}

function excerpt(text, limit) {
  const notice = '\n\n[Past tool result excerpt. The complete result is in Studio history. Use read-only checks for omitted evidence.]\n\n'
  const tail = Math.floor((limit - notice.length) / 4)
  return (text.slice(0, limit - tail - notice.length) + notice + text.slice(-tail)).toWellFormed()
}

function projectHistory(messages) {
  const boundary = messages.findLastIndex(isUserInput)
  if (boundary < 1) return messages
  const namesById = new Map()
  const results = []
  let historicalLength = 0
  for (let i = 0; i < boundary; i++) {
    const message = messages[i]
    if (message?.role === 'assistant' && Array.isArray(message.tool_calls)) {
      for (const call of message.tool_calls) {
        if (typeof call?.id === 'string') namesById.set(call.id, call.function?.name)
      }
    } else if (message?.role === 'tool' && excerptTools.has(namesById.get(message.tool_call_id)) &&
        typeof message.content === 'string') {
      results.push(i)
      historicalLength += message.content.length
    }
  }
  if (historicalLength < historyThreshold) return messages

  // Spend detail on the newest completed results first. Every older result can
  // still carry its own short head/tail preview and original tool call identity.
  const projected = messages.slice()
  let detailRemaining = detailBudget
  for (const index of results.reverse()) {
    const message = messages[index]
    const limit = minimumPreview + Math.min(detailRemaining, maximumPreview - minimumPreview)
    if (message.content.length > limit) projected[index] = { ...message, content: excerpt(message.content, limit) }
    detailRemaining -= Math.max(0, projected[index].content.length - minimumPreview)
  }
  return projected
}

module.exports = { projectHistory }
