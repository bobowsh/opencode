---
doc_type: feature-ff-note
feature: auto-detect-file-encoding
date: 2026-05-04
requirement: ""
tags: [encoding, gbk, file-read, file-write, bom, desktop]
---

## 做了什么
为文件编辑/写入功能添加自动编码检测和保持原编码写入的能力，支持 GBK/GB2312/GB18030 编码的中文文件在编辑后保持原编码格式不丢失。同时修复桌面版（packages/app）查看项目文件时 GBK 文件显示乱码的问题。

## 改了哪些
- packages/opencode/src/util/bom.ts — 添加 detectEncoding()、readFileWithEncoding()、writeFileWithEncoding()、syncFileWithEncoding() 函数，使用 iconv-lite 处理 GBK 编码
- packages/opencode/src/tool/edit.ts — 使用 readFileWithEncoding 和 writeFileWithEncoding 替换原 readFile 和 writeWithDirs，保持原文件编码
- packages/opencode/src/tool/write.ts — 使用 readFileWithEncoding 和 writeFileWithEncoding 替换原 readFile 和 writeWithDirs，保持原文件编码
- packages/opencode/src/file/index.ts — 修改 File.read 函数，使用 Bom.readFileWithEncoding 替换 appFs.readFileString，使桌面版查看文件时正确处理 GBK 编码

## 怎么验证的
单元测试：`packages/opencode/test/tool/encoding.test.ts`，使用 bun test 运行，11 个测试全部通过：

| # | 测试场景 | 结果 |
|---|---------|------|
| 1 | Bom.readFileWithEncoding - 检测 GBK 编码 | ✓ |
| 2 | Bom.readFileWithEncoding - 检测 UTF-8 编码 | ✓ |
| 3 | Bom.readFileWithEncoding - 读取 GBK 多行文件 | ✓ |
| 4 | Bom.writeFileWithEncoding - 写入 GBK 并保持编码 | ✓ |
| 5 | Bom.writeFileWithEncoding - 写入 UTF-8 并保持编码 | ✓ |
| 6 | Bom.writeFileWithEncoding - 写入 GBK 多行 | ✓ |
| 7 | edit + preserve - 编辑 GBK 保持编码 | ✓ |
| 8 | edit + preserve - 多次编辑 GBK 保持编码 | ✓ |
| 9 | edit + preserve - 编辑 UTF-8 保持编码 | ✓ |
| 10 | ReadTool limit/offset - GBK 文件带行数限制读取 | ✓ |
| 11 | ReadTool limit/offset - UTF-8 文件带行数限制读取 | ✓ |

## 顺手发现（可选，不阻塞）
- 桌面版通过 sdk.client.file.read() 调用后端 file/index.ts 的 read 函数
- read 函数原来使用 appFs.readFileString() 默认 UTF-8 读取，导致 GBK 乱码
- 改用 Bom.readFileWithEncoding() 后自动检测编码，GBK 文件正确显示

---

## 实际工具测试 (2026-05-09)

### 测试方法
使用 edit 工具编辑现有 .cpp 文件，追加内容后检查编码是否保持。

### 测试结果
✅ **通过**

| 测试项 | 期望结果 | 实际结果 |
|--------|-----------|----------|
| 编辑 GBK 文件追加内容 | 编码保持 GBK | GBK 编码保持，追加内容也是 GBK (`\xd7\xb7\xbc\xd3...`) |

### 验证代码
```typescript
// packages/opencode/src/tool/edit.ts:93,153
const source = yield* Bom.readFileWithEncoding(afs, filePath)
yield* Bom.writeFileWithEncoding(afs, filePath, { encoding: source.encoding })
```

### 测试文件
- 测试目录: `d:\Users\bobowsh\AppData\Local\Temp\test-encoding\test.cpp`
- 初始内容: GBK 编码 (`// 中文注释测试`)
- 追加内容: GBK 编码 (`// 追加中文测试内容`)
- 测试版本: 1.14.44
