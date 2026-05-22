import { describe, expect, test } from "bun:test"
import { transformMermaidHtml } from "./markdown"

function pre(code: string, lang?: string) {
  const cls = lang ? ` class="language-${lang}"` : ""
  return `<pre><code${cls}>${code}</code></pre>`
}

describe("transformMermaidHtml", () => {
  test("将 graph TD 代码块转为 div.mermaid", () => {
    const code = "graph TD\n  A[Start] --> B[End]"
    const escaped = code.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    const html = pre(escaped)
    const result = transformMermaidHtml(html)
    expect(result).toBe(`<div class="mermaid">${escaped}</div>`)
  })

  test("将 flowchart LR 代码块转为 div.mermaid", () => {
    const code = "flowchart LR\n  A-->B"
    const escaped = code.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    const result = transformMermaidHtml(pre(escaped))
    expect(result).toBe(`<div class="mermaid">${escaped}</div>`)
  })

  test("将 sequenceDiagram 代码块转为 div.mermaid", () => {
    const code = "sequenceDiagram\n  Alice->>John: Hello"
    const escaped = code.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    const result = transformMermaidHtml(pre(escaped))
    expect(result).toBe(`<div class="mermaid">${escaped}</div>`)
  })

  test("保持非 mermaid 代码块不变", () => {
    const html = pre('<span style="color:red">const x = 1</span>', "js")
    expect(transformMermaidHtml(html)).toBe(html)
  })

  test("保持未知关键词的代码块不变", () => {
    const html = pre("something random")
    expect(transformMermaidHtml(html)).toBe(html)
  })

  test("处理无内容代码块", () => {
    const html = pre("")
    expect(transformMermaidHtml(html)).toBe(html)
  })

  test("处理多代码块：只转换 mermaid 块", () => {
    const jsCode = '<pre><code class="language-js"><span>const x = 1</span></code></pre>'
    const mmd = "graph TD\n  A-->B"
    const mmdEscaped = mmd.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    const mmdPre = pre(mmdEscaped)
    const mixed = jsCode + "\n" + mmdPre
    const result = transformMermaidHtml(mixed)
    expect(result).toBe(jsCode + "\n" + `<div class="mermaid">${mmdEscaped}</div>`)
  })

  test("解码并重新编码 HTML 实体，避免双重编码", () => {
    const code = "graph LR\n  A--&gt;B"
    const escaped = "graph LR\n  A--&amp;gt;B"
    const result = transformMermaidHtml(pre(escaped))
    // &gt; 被解码为 >，然后重新编码为 &gt;
    expect(result).toBe('<div class="mermaid">graph LR\n  A--&gt;B</div>')
  })

  test("识别缩写图类型：pie", () => {
    const code = "pie title Pets\n  \"Dogs\" : 40\n  \"Cats\" : 60"
    const escaped = code.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    const result = transformMermaidHtml(pre(escaped))
    expect(result).toBe(`<div class="mermaid">${escaped}</div>`)
  })

  test("sequenceDiagram 不区分大小写", () => {
    const code = "SEQUENCEDIAGRAM\n  A->>B: hi"
    const escaped = code.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    const result = transformMermaidHtml(pre(escaped))
    expect(result).toBe(`<div class="mermaid">${escaped}</div>`)
  })
})
