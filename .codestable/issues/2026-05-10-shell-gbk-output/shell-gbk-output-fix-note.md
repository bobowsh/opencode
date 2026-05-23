---
doc_type: issue-fix
issue: 2026-05-10-shell-gbk-output
title: Windows Shell 模式 GBK 编码输出乱码修复
severity: medium
tags: [shell, encoding, gbk, windows, terminal]
status: fixed
created_at: 2026-05-10
resolved_at: 2026-05-10
---

## 问题

Windows 下按 `!` 切换到 Shell 模式执行命令，GBK 编码的输出显示为乱码。

## 根因分析

### 错误分析（第一次）

最初认为根因在 PTY 层（`src/pty/index.ts` 的 `onData` 回调无编码转换），并在 `onData` 中添加了 `decodeWithEncoding`。

**结论**：该修复**无效**——PTY 层的数据流和 Shell 模式的数据流是两条独立的路径。

### 正确分析

Shell 模式的数据路径：`prompt.ts:870` 使用 `Stream.decodeText(handle.all)` 直接解码，无法处理 GBK 字节流。

正确修复位置：`src/session/prompt.ts:871` 改用 `Stream.runCollect(handle.all)` 获取原始字节，再调用 `decodeWithEncoding()` 解码。

## 修复方案

### 代码改动

#### 1. `src/util/bom.ts`

扩展 `decodeWithEncoding` 函数，支持更多编码：

```typescript
export function decodeWithEncoding(buffer: Uint8Array): string {
  const encoding = detectEncoding(buffer)
  if (encoding === "gbk") {
    return iconv.decode(buffer, "gbk")
  } else if (encoding === "latin1") {
    return iconv.decode(buffer, "latin1")
  }
  return new TextDecoder("utf-8", { ignoreBOM: true }).decode(buffer)
}
```

同时导出 `detectEncoding` 函数供复用。

#### 2. `src/session/prompt.ts`（第 869-878 行）

修改 Shell 模式输出处理：

```typescript
// 原来（乱码）
const output = yield* Stream.decodeText(handle.all)

// 修复后（正常）
const allBytes = yield* Stream.runCollect(handle.all)
const total = new Uint8Array(
  allBytes.reduce((acc, chunk) => acc + chunk.length, 0)
)
let offset = 0
for (const chunk of allBytes) {
  total.set(chunk, offset)
  offset += chunk.length
}
output = decodeWithEncoding(total)
```

## 影响范围

- 修改文件：
  - `packages/opencode/src/util/bom.ts` - 添加 `decodeWithEncoding` 函数
  - `packages/opencode/src/session/prompt.ts` - Shell 模式使用编码转换

## 验证方式

1. 启动 opencode
2. 按 `!` 切换到 Shell 模式
3. 执行 `dir` 命令
4. 确认中文目录名正确显示

## 遗留问题

- PTY 模式乱码未解决（用户确认无需处理）