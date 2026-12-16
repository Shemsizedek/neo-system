const API_URL = 'https://api.deepseek.com/responses'
const MAX_OUTPUT_TOKENS = 8192

function extractText(body) {
  if (typeof body?.output_text === 'string') return body.output_text
  if (!Array.isArray(body?.output)) return ''
  return body.output
    .filter((item) => item?.type === 'message' && item?.role === 'assistant' && item?.status === 'completed')
    .flatMap((item) => Array.isArray(item.content) ? item.content : [])
    .filter((part) => part?.type === 'output_text' && typeof part.text === 'string')
    .map((part) => part.text)
    .join('')
}

export function createDeepSeekAdapter({
  apiKey,
  allowedSubjectId,
  model = 'deepseek-flash',
  fetchImpl = fetch,
  timeoutMs = 30_000,
} = {}) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 120_000) {
    throw new TypeError('DeepSeek timeout must be between 1 and 120000 milliseconds')
  }

  return {
    id: 'deepseek',
    allowedSubjectId: typeof allowedSubjectId === 'string' ? allowedSubjectId.trim() : '',
    configured: Boolean(typeof apiKey === 'string' && apiKey.trim() && typeof allowedSubjectId === 'string' && allowedSubjectId.trim()),
    async invoke({ system = '', prompt, maxTokens = 2048 } = {}) {
      if (typeof apiKey !== 'string' || !apiKey.trim()) {
        throw new Error('DEEPSEEK_API_KEY is not configured')
      }
      if (typeof prompt !== 'string' || !prompt.trim()) {
        throw new TypeError('prompt is required')
      }
      if (typeof system !== 'string') {
        throw new TypeError('system must be a string')
      }
      if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > MAX_OUTPUT_TOKENS) {
        throw new TypeError(`maxTokens must be between 1 and ${MAX_OUTPUT_TOKENS}`)
      }

      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(new Error('DeepSeek request timed out')), timeoutMs)
      try {
        const response = await fetchImpl(API_URL, {
          method: 'POST',
          redirect: 'error',
          signal: controller.signal,
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            instructions: system,
            input: prompt,
            max_output_tokens: maxTokens,
            tool_choice: 'none',
          }),
        })

        if (!response.ok) {
          throw new Error(`DeepSeek request failed (${response.status})`)
        }

        const body = await response.json()
        if (body?.status !== 'completed') {
          throw new Error('DeepSeek returned an incomplete response')
        }
        const text = extractText(body)
        if (!text.trim()) {
          throw new Error('DeepSeek returned no completed text output')
        }

        // Do not return raw provider payloads, reasoning traces, or provider conversation state.
        return { provider: 'deepseek', model: body.model || model, text }
      } finally {
        clearTimeout(timer)
      }
    },
  }
}
