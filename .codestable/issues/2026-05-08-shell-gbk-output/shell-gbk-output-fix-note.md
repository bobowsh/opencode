---
doc_type: issue-fix
title: Shell 输出 GBK/GB2312 编码修复
severity: medium
tags: [shell, encoding, gbk, output]
status: fixed
created_at: 2026-05-08
resolved_at: 2026-05-23
---

## 问题

Shell 输出的内容如果是 GBK 或 GB2312 编码，显示为乱码。

## 根因分析

`packages/opencode/src/tool/bash.ts` 使用 `Stream.decodeText(handle.all)` 解码，假设 UTF-8 编码，无法处理 GBK/GB2312 编码的输出。

## 修复方案

采用**流式编码检测**策略：

1. **即时检测**：每个 chunk 包含高位字节时立即检测编码
2. **流式解码**：检测到非 UTF-8 编码（如 GBK）后，使用 iconv-lite 解码
3. **避免重复**：检测到编码后不再重复解码当前 chunk
4. **保持实时性**：边接收数据边处理，用户无需等待命令完成

### 代码改动

**文件**: `packages/opencode/src/tool/bash.ts`

- 添加 `detectEncoding()` 函数（第 31-93 行）
- 添加 `decodeWithEncoding()` 函数（第 96-108 行）
- 修改流处理逻辑（第 532-582 行）：
  - 每个 chunk 包含高位字节时立即检测编码
  - 检测到编码后，buffer 内容用对应编码解码到 pending
  - 后续 chunk 直接用对应编码解码，不再重复处理已检测的内容

### 新增依赖

- `iconv-lite`（已在项目中）

## 验证

- TypeScript 类型检查通过
- 流式处理保持实时输出能力

## 相关文件

- `packages/opencode/src/tool/bash.ts`
- `packages/opencode/src/tool/read.ts`（参考 detectEncoding 实现）

---

## 实际工具测试 (2026-05-09)

### 测试方法
创建 GBK 编码的 .bat 脚本，使用 bash 工具执行，检查输出是否正确显示中文。

### 测试结果
✅ **通过**

| 测试项 | 期望结果 | 实际结果 |
|--------|-----------|----------|
| 执行 GBK 脚本 | 正确显示中文 | 中文正确显示 (`中文GBK输出`、`完成`) |

### 验证代码
```typescript
// packages/opencode/src/tool/shell.ts:30-107
function detectEncoding(buffer: Buffer): DetectedEncoding {
  // 检测 GBK/UTF-8/UTF-16LE 编码
  // 统计 gbkSequences 和 utf8Sequences 判断编码类型
}

function decodeWithEncoding(buffer: Buffer): string {
  const encoding = detectEncoding(buffer)
  if (encoding === "gbk") return iconv.decode(buffer, "gbk")
  // ...
}
```

### 测试文件
- 测试目录: `d:\Users\bobowsh\AppData\Local\Temp\test-encoding\test-gbk.bat`
- 脚本内容: GBK 编码的 `echo 中文GBK输出` 和 `echo 完成`
- 测试版本: 1.14.44