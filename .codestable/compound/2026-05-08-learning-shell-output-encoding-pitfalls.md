---
doc_type: learning
track: pitfall
date: 2026-05-08
component: [shell, encoding, gbk, output, stream]
tags: [shell, encoding, gbk, output, windows, stream-processing]
severity: medium
status: resolved
updated: 2026-05-10
---

# Shell 输出编码检测踩坑记录

## 背景

为 opencode 添加 shell 输出的 GBK/GB2312 编码检测和正确显示功能，涉及 `packages/opencode/src/tool/bash.ts`。

## 坑点 1：一次性收集字节导致实时输出失效

**现象**：最初将 `Stream.decodeText(handle.all)` 改成先 `Stream.runCollect(handle.all)` 收集所有字节，再检测编码并解码。但用户反馈这会影响实时输出体验（需要等待命令完成才能看到输出）。

**尝试过**：
- 先收集所有字节再解码 → 影响用户体验，用户拒绝

**根因**：流式处理的核心是边接收边输出，不能等命令完成才输出第一批内容。

**解法**：改为真正的流式处理——每个 chunk 包含高位字节时立即检测编码，后续 chunk 用对应解码器处理。

**教训**：流式处理不能牺牲实时性，编码检测必须与流处理同步进行。

## 坑点 2：固定字节阈值检测失败

**现象**：设置 1024 字节阈值后才检测编码，但 `dir e:` 等命令输出经常小于 1024 字节，导致编码检测逻辑不触发。

**尝试过**：
- 用 1024 字节作为检测阈值 → 短输出时检测不触发

**根因**：Windows 命令的输出量通常较小，固定大阈值无法覆盖常见场景。

**解法**：每个 chunk 包含高位字节（`b > 127`）时立即触发编码检测。

**教训**：流式编码检测的触发条件应该是"当前 chunk 有高位字节"，而非"累计 buffer 达到某阈值"。

## 坑点 3：重复解码导致输出重复

**现象**：检测到编码后，用 iconv 解码 buffer 的内容到 pending，但在后续处理 pending 时又重复解码了一次 chunk，导致每个中文字符出现两次。

**尝试过**：
- 检测到编码后 pending 解码 buffer，后续又解码 combined → 重复

**根因**：检测到编码时已经将 buffer 解码到 pending，后续不应该再解码 chunk。

**解法**：
- 检测到编码后：buffer 内容解码到 pending，buffer 清空
- 后续 chunk 处理：pending 直接输出，不再重复解码

**教训**：编码切换点的前后数据要明确边界，避免重复处理。

## 知识 1：流式编码检测的正确模式

```typescript
let encoding: DetectedEncoding = "utf-8"
let buffer = Buffer.alloc(0)
let pending = ""

Stream.runForEach(stream, (chunk: Uint8Array) => {
  const chunkBuffer = Buffer.from(chunk)

  // 检测阶段：仅当 UTF-8 且当前 chunk 有高位字节
  if (encoding === "utf-8" && chunkBuffer.some(b => b > 127)) {
    const detected = detectEncoding(buffer.slice(0, Math.min(4096, buffer.length)))
    if (detected !== "utf-8") {
      encoding = detected
      if (encoding === "gbk") {
        pending = iconv.decode(buffer, "gbk")
      }
      buffer = Buffer.alloc(0)
    }
  }

  // 解码阶段：按检测到的编码处理
  let text: string
  if (encoding === "gbk") {
    if (buffer.length > 0) {
      text = pending + iconv.decode(Buffer.concat([buffer, chunkBuffer]), "gbk")
    } else {
      text = pending
    }
    pending = ""
    buffer = Buffer.alloc(0)
  } else {
    text = pending + new TextDecoder("utf-8").decode(chunk, { stream: true })
    pending = ""
  }

  // 输出 text...
})
```

**关键点**：
- 触发检测的条件是"当前 chunk 有高位字节"，不是"buffer 达到某大小"
- 检测到编码后立刻清空 buffer，避免后续重复处理
- pending 只在编码切换时填充，后续 chunk 直接输出 pending

## 可复用模式

- **流式编码检测触发条件**：当前 chunk 包含高位字节时立即检测，而非累计 buffer 大小
- **编码切换边界处理**：检测到编码时 buffer 内容已解码到 pending，后续不再处理 buffer
- **检测逻辑复用**：detectEncoding 函数与文件读取（read.ts）共用同一份实现
- **实时性优先**：流式处理必须保持边收边发，不能等全部收完再处理

## 坑点 4：误判根因导致修复无效

**现象**：2026-05-10 更新时发现，之前在 PTY 层（`src/pty/index.ts`）添加的编码转换并未真正解决 Shell 模式乱码问题。

**尝试过**：
- 在 `src/pty/index.ts` 的 `onData` 回调中添加 `decodeWithEncoding` 编码转换 → **无效**

**根因**：Shell 模式（按 `!` 切换）的数据路径和 PTY 模式是**两条独立的路径**。PTY 层的修复不会影响 Shell 模式的输出。真正需要修复的位置是 `src/session/prompt.ts` 的 Shell 模式输出处理。

**教训**：
- 修复前必须确认**数据流的正确路径**
- 不能因为某个模块"名字相似"就误判根因位置
- PTY 模式和 Shell 模式在 opencode 中是独立的实现路径

## 相关文件

- `packages/opencode/src/tool/bash.ts` - shell 输出流处理逻辑
- `packages/opencode/src/tool/read.ts` - 文件编码检测参考实现
- `.codestable/issues/2026-05-10-shell-gbk-output/` - issue 修复记录（2026-05-10 更新）