import MarkdownIt from 'markdown-it'
import hljs from 'highlight.js'

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const md: MarkdownIt = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
  typographer: true,
})

md.renderer.rules.fence = (tokens, idx) => {
  const token = tokens[idx]
  const rawCode = token.content
  const info = token.info ? md.utils.unescapeAll(token.info).trim() : ''
  const normalizedLang = (info.split(/\s+/)[0] || '').toLowerCase()

  let highlighted = ''
  let displayLang = normalizedLang || 'text'

  if (normalizedLang && hljs.getLanguage(normalizedLang)) {
    try {
      highlighted = hljs.highlight(rawCode, { language: normalizedLang, ignoreIllegals: true }).value
    } catch {
      highlighted = escapeHtml(rawCode)
    }
  } else {
    try {
      const auto = hljs.highlightAuto(rawCode)
      highlighted = auto.value
      if (auto.language) displayLang = auto.language
    } catch {
      highlighted = escapeHtml(rawCode)
    }
  }

  const encodedRaw = encodeURIComponent(rawCode)
  return (
    `<div class="code-block">` +
    `<div class="code-block-header">` +
    `<span class="code-lang">${escapeHtml(displayLang)}</span>` +
    `<button type="button" class="code-copy-btn" data-copy-code="${encodedRaw}">复制代码</button>` +
    `</div>` +
    `<pre class="hljs"><code>${highlighted}</code></pre>` +
    `</div>\n`
  )
}

const defaultLinkOpen =
  md.renderer.rules.link_open ||
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))

md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  tokens[idx].attrSet('target', '_blank')
  tokens[idx].attrSet('rel', 'noopener noreferrer')
  return defaultLinkOpen(tokens, idx, options, env, self)
}

export function splitReasoning(source: string): { thinking: string; answer: string; thinkingDone: boolean } {
  if (!source) return { thinking: '', answer: '', thinkingDone: true }
  const openIdx = source.indexOf('<think>')
  if (openIdx === -1) {
    return { thinking: '', answer: source, thinkingDone: true }
  }
  const closeIdx = source.indexOf('</think>', openIdx)
  if (closeIdx === -1) {
    const rawThink = source.slice(openIdx + 7).replace(/<!--[\s\S]*?-->/g, '').trim()
    return { thinking: rawThink, answer: source.slice(0, openIdx).trim(), thinkingDone: false }
  }
  const rawThink = source.slice(openIdx + 7, closeIdx).replace(/<!--[\s\S]*?-->/g, '').trim()
  const answer = (source.slice(0, openIdx) + source.slice(closeIdx + 8)).trim()
  return { thinking: rawThink, answer, thinkingDone: true }
}

export function renderMarkdown(source: string): string {
  if (!source) return ''
  return md.render(source)
}
