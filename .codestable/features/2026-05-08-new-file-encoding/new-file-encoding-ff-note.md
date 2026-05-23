---
doc_type: feature-design
track: feature
date: 2026-05-08
status: completed
components: [file-creation, encoding]
tags: [encoding, gbk, utf-8, file-creation]
---

# 新建文件默认编码功能

## 1. 需求摘要

在 Windows 环境下创建新文件时，根据文件类型自动选择合适的编码：
- C++ 头文件（.h, .hpp, .hxx）和源文件（.cpp, .c, .cc, .cxx）：GBK
- VS 相关工程文件（.sln, .vcxproj, .vcxproj.filters, .csproj, .fsproj）：GBK
- XML 文件（.xml, .xaml, .xsd, .xsl, .xslt）：GBK
- .icd 文件：GBK
- 其他文件：UTF-8

**为什么需要**：Windows 传统项目（尤其是 C++/VS 项目）默认使用 GBK 编码，创建新文件时使用 UTF-8 会导致编译时字符编码问题或与旧代码不一致。

## 2. 设计方案

### 2.1 核心逻辑

在配置文件中添加 `fileEncoding` 配置项，支持用户自定义文件类型到编码的映射：

```jsonc
// opencode.jsonc
{
  "fileEncoding": {
    "map": {
      ".h": "gbk",
      ".cpp": "gbk",
      ".sln": "gbk",
      ".xml": "gbk"
    },
    "default": "utf-8"
  }
}
```

代码逻辑：
1. 读取配置中的 `fileEncoding.map` 作为编码映射表
2. 如果未配置，使用内置默认值（与之前硬编码逻辑一致）
3. `fileEncoding.default` 指定未匹配类型时的默认编码（默认 "utf-8"）

### 2.2 涉及文件

- `packages/opencode/src/config/encoding.ts` - 新增配置文件模块
- `packages/opencode/src/config/config.ts` - 添加 fileEncoding 字段到 Schema
- `packages/opencode/src/tool/write.ts` - 从配置读取映射表而非使用硬编码

### 2.3 配置 Schema 设计

```typescript
// packages/opencode/src/config/encoding.ts
export const FileEncodingMap = Schema.Record(Schema.String, Schema.Literals("gbk", "utf-8"))

export const FileEncodingInfo = Schema.Struct({
  map: Schema.optional(FileEncodingMap).annotate({
    description: "文件扩展名到编码的映射表",
  }),
  default: Schema.optional(Schema.Literals("gbk", "utf-8")).annotate({
    description: "未匹配文件类型的默认编码",
  }),
})

// packages/opencode/src/config/config.ts 添加字段
fileEncoding: Schema.optional(ConfigEncoding.FileEncodingInfo)
```

### 2.4 默认映射（内置）

```typescript
const DEFAULT_ENCODING_MAP: Record<string, FileEncoding> = {
  ".h": "gbk", ".hpp": "gbk", ".hxx": "gbk",
  ".cpp": "gbk", ".c": "gbk", ".cc": "gbk", ".cxx": "gbk",
  ".sln": "gbk", ".vcproj": "gbk", ".vcxproj": "gbk", ".vcxproj.filters": "gbk",
  ".csproj": "gbk", ".fsproj": "gbk",
  ".xml": "gbk", ".xaml": "gbk", ".xsd": "gbk", ".xsl": "gbk", ".xslt": "gbk",
  ".icd": "gbk",
}
```

## 3. 验收标准

1. 默认行为（不配置）：创建 .cpp/.h 文件时，文件以 GBK 编码保存
2. 默认行为（不配置）：创建 .xml/.sln 文件时，文件以 GBK 编码保存
3. 默认行为（不配置）：创建 .txt/.md/.json 文件时，文件以 UTF-8 编码保存
4. 用户配置：可在配置文件中自定义文件类型映射，如 `{"fileEncoding": {"map": {".go": "utf-8"}}}`
5. 用户配置：可自定义默认编码 `{"fileEncoding": {"default": "gbk"}}`
6. 配置优先级：用户配置覆盖内置默认值
7. 单元测试覆盖核心逻辑

## 4. 推进步骤

1. 创建 `packages/opencode/src/config/encoding.ts`，定义 Schema
2. 在 `packages/opencode/src/config/config.ts` 添加 `fileEncoding` 字段
3. 修改 write.ts，从 Config.Service 读取映射配置，无配置时回退默认值
4. 单元测试：创建 `test/tool/write-encoding.test.ts`，验证：
   - getDefaultEncoding 对各文件类型返回正确编码（默认配置）
   - 用户自定义映射生效
   - 创建 .cpp 文件实际以 GBK 编码保存
   - 创建 .txt 文件实际以 UTF-8 编码保存
5. 手动验证（可选）：创建实际文件用 iconv 检测编码

## 相关文件

- `packages/opencode/src/tool/write.ts`
- `packages/opencode/src/tool/read.ts`（参考编码处理）
- `packages/opencode/src/tool/bash.ts`（参考 iconv-lite 使用）

---

## 测试结果 (2026-05-09)

### 测试方法
使用 write 工具直接创建 .cpp 文件，检查文件编码。

### 测试结果
✅ **通过**

| 测试项 | 期望结果 | 实际结果 |
|--------|-----------|----------|
| 创建 test.cpp 包含中文 | GBK 编码 | GBK 编码 (`\xd6\xd0\xce\xc4` = "中文") |

### 验证代码
```typescript
// packages/opencode/src/tool/write.ts:22-42
const ENCODING_MAP = {
  ".h": "gbk", ".cpp": "gbk", ".c": "gbk",
  ".sln": "gbk", ".vcxproj": "gbk", ".csproj": "gbk",
  ".xml": "gbk", ".xaml": "gbk",
}
```

### 测试文件
- 测试目录: `d:\Users\bobowsh\AppData\Local\Temp\test-encoding`
- 测试版本: 1.14.44