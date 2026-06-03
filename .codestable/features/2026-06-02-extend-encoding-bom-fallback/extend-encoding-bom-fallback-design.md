---
doc_type: feature-design
feature: 2026-06-02-extend-encoding-bom-fallback
status: approved
summary: 文件编码支持扩展 — GB18030 显式支持 + 完整 BOM 场景（UTF-16/GB18030）+ 失败回退
tags: [encoding, bom, gb18030, utf-16, fallback, gbk]
requirement: encoding-support
---

# 文件编码支持扩展 — 方案设计

> Stage 1 | 2026-06-02 | 下一步：review → approved → checklist

## 第 0 节 — 范围与约定

### 0.1 需求摘要

**要解决的真问题**：当前 `packages/opencode/src/util/bom.ts` 编码检测虽能识别 GB18030 / UTF-16 LE / UTF-16 BE，但**编码处理路径不完整**——检测出来之后会被错误地按 UTF-8 解码，乱码；写入时不写非 UTF-8 的 BOM，跨工具互通时丢标识；iconv 解码失败时整个 Effect 失败、调用方（edit/write 工具）没有回退策略。

**核心行为**：

1. **GB18030 显式支持** — `decodeWithEncoding` / `readFileWithEncoding` 走 iconv-lite 的 `gb18030` 解码（GB18030 是 GBK 的超集，向下兼容 GBK/GB2312）
2. **BOM 场景扩展** — UTF-16 LE / UTF-16 BE / GB18030 三种 BOM：检测后**剥离** BOM、读取内容；写入时**按 encoding 选择性补 BOM**
3. **失败回退** — 检测/解码/写入失败时，记录错误 + 回退到默认 UTF-8 + 在 `EncodingResult` / 工具输出中携带 fallback 标记

**成功标准**：

- 含 UTF-16 LE/BE BOM 的文件能被正确解码（不再走 UTF-8 分支乱码）
- GB18030 编码文件（含 GBK/GB2312 内容）能被正确识别和解码
- 写入 GB18030 / UTF-16 LE 文件时会按规范补 BOM 头
- 解码失败（iconv 抛错、文件损坏）时返回 fallback 标记，不让整个工具调用失败
- 所有现有单测继续通过（11 个 `encoding.test.ts` + 24 个 `write-encoding.test.ts`）

**明确不做**：

- 不修改 `ConfigEncoding.getFileEncoding` 的扩展名映射表（仅 gbk/utf8 二选一）
- 不引入其他编码（Shift-JIS、EUC-KR、Big5 等）—— 范围守护，需求说"只认 UTF-8、UTF-16（带 BOM）和 GBK/GB2312/GB18030"
- 不改 `requirements/encoding-support.md` 的边界定义
- 不修改 `decodeWithEncoding` 的纯函数签名（仅调整内部实现 + 新增 `decodeWithBom`）

### 0.2 术语约定

| 术语 | 含义 |
|------|------|
| GB18030 | 中国国家强制标准，GBK 的超集，理论上覆盖所有 Unicode CJK |
| BOM | Byte Order Mark，文件头标识编码的字节序标记 |
| BOM 剥离 | 读取文件时去掉头部 BOM 字节，文本内容不含 BOM |
| BOM 补全 | 写入文件时按 encoding 在头部写入对应 BOM 字节 |
| fallback 标记 | 读取/写入失败时在返回结构里带的标记位，调用方根据此判断是否需要提示用户 |
| 失败回退 | 检测/解码失败时，按 UTF-8 重新读取/写入并记录错误 |

### 0.3 复杂度档位

走默认档位——单文件（bom.ts）+ 单测试文件（encoding.test.ts）扩展，影响 3 个调用方（edit.ts / write.ts / file/index.ts）的错误处理路径，不涉及跨子系统架构变更。

---

## 第 1 节 — 决策与约束

### 1.1 功能放在哪儿

**主战场**：`packages/opencode/src/util/bom.ts`

- 新增 `gb18030` 到 `decodeWithEncoding` 的 iconv 分支
- 重构 `decodeWithEncoding` 为支持 BOM 剥离的版本（或新增 `decodeWithBom`）
- 修改 `encodeTextWithBom` 支持 UTF-16 LE / UTF-16 BE / GB18030 三种 BOM
- 改 `readFileWithEncoding` 引入 Result 类型 / 加 `fallback` 标记
- 改 `writeFileWithEncoding` 引入 Result 类型 / 加 `fallback` 标记

**调用方改动**（每处 < 10 行）：

- `packages/opencode/src/tool/edit.ts` — EditTool execute 加 fallback 处理
- `packages/opencode/src/tool/write.ts` — WriteTool execute 加 fallback 处理
- `packages/opencode/src/file/index.ts:547-550` — File.read 把 `.catch(() => "")` 替换为可观测的 fallback 日志

**为什么不放 config/encoding.ts**：`ConfigEncoding` 只管"新建文件按扩展名选编码"，是单向的扩展名→编码映射。GB18030/BOM 是已存在文件的解码/重写问题，跟扩展名映射无关。

**为什么不放 `tool/`**：bom.ts 已是 `util/` 下的纯模块，跨工具复用。`tool/` 下的 edit/write 各自消费 bom，不应在 tool 里实现编码逻辑。

### 1.2 不做什么

- 不修改 `requirements/encoding-support.md` 边界（仍只认 UTF-8 / UTF-16 / GBK 系）
- 不修改 `ConfigEncoding.getFileEncoding` 扩展名表
- 不修改 `FileEncoding` Schema（保持 "gbk" | "utf8" 二选一）
- 不改 `decodeWithEncoding` 的纯函数签名（保持同名同形，内部多支持 gb18030）
- 不改 `split` / `join` 行为（这两个只针对 utf8 BOM，逻辑独立）
- 不写 charset 探测工具（超出范围）

### 1.3 关键约束

- `decodeWithEncoding(buffer)` 签名不变 — 内部支持 gb18030
- `readFileWithEncoding(fs, filePath)` / `writeFileWithEncoding(fs, filePath, text, options)` 的 Effect 行为变化需要类型化（要么返回结构加 `fallback` 字段、要么保留旧 API 加新 `*Safe` 变体）— **关键设计点，见 2.1**
- 写入失败**不静默回退到 UTF-8** —— 将 GBK 误写成 UTF-8 是破坏性副作用，必须失败
- 读取失败**允许回退到 UTF-8** —— 数据在内存里，可以"次优但可用"
- 失败回退必须在 `EncodingResult` / 工具输出中可观测（带 fallback 标记 + Log 记录）
- `edit.ts` / `write.ts` 工具执行不能在编码错误时中断整个调用——返回工具输出字符串里包含警告

### 1.4 关键设计点（需用户拍板）

**A. 失败回退的 API 形态**

候选：
- (a) 改 `EncodingResult` 加 `fallback?: { reason: string; originalEncoding: string }` 字段
- (b) 新增 `readFileWithEncodingSafe` / `writeFileWithEncodingSafe` 变体，保留旧 API
- (c) 改 `EncodingResult` 为联合类型 `{ ok: true; result: EncodingResult } | { ok: false; fallback: EncodingResult; reason: string }`

倾向 (a) — 改动面最小，下游只需检查 `fallback` 字段。**(b) 会产生并行 API 让用户选择困难；(c) 类型系统噪音大。**

**B. 写入失败的语义**

候选：
- (i) Effect 失败（写不出去）—— 调用方必须显式处理
- (ii) 返回带 `fallback` 标记的成功结果，但内容**仍然是用户原本传入的文本**（不写磁盘）
- (iii) Effect 失败 + 在错误信息里建议回退到 UTF-8

倾向 (i) —— **写错的代价是数据被破坏**，必须在 Effect 失败中暴露。

**读取失败的语义**（与 B 配对）：

- 倾向：失败时 Effect 仍然成功（不中断工具调用），返回带 `fallback` 标记的 `EncodingResult`，内容按 UTF-8 解码（替换字符 U+FFFD），同时打 Log 警告

**C. UTF-16 解码路径**

候选：
- (i) `readFileWithEncoding` 检测到 utf16le/utf16be 时用 `TextDecoder` 解码（原生 API，性能好）
- (ii) 统一用 iconv-lite 解码

倾向 (ii) —— **保持现有"非 utf8 走 iconv"模式不变**，避免引入两种解码路径。

**D. UTF-16 写入路径**

候选：
- (i) `encodeText` 用 `TextEncoder`（仅支持 utf8）失败时 fallback 到 iconv
- (ii) `encodeText` 一开始就分 utf8 / 其他，utf8 用 `TextEncoder`，其他用 iconv

倾向 (ii) —— **保持现有实现逻辑**（`if (encoding === "utf8") return new TextEncoder().encode(text)`），iconv-lite 支持 utf16le/utf16be/gb18030。

**E. 是否新增 schema 扩展**

候选：
- (i) 不改 `ConfigEncoding`，GB18030 仅作为"读到 GBK 系时回退到 gb18030 解码"的内部实现
- (ii) 扩展 `ConfigEncoding.FileEncoding` 加入 `"gb18030"`，用户可配

倾向 (i) —— 用户视角的"GBK"配置就是 GB18030 解码（GB18030 是 GBK 超集，向下兼容）；扩 Schema 会让配置复杂化。**GB18030 是内部能力，不是用户选项。**

### 1.5 依赖项

- `iconv-lite` 已支持 gb18030、utf16le、utf16be —— 现有依赖，无需新增
- 现有 `UTF8_BOM` 常量需扩展为编码→BOM 字节映射

---

## 第 2 节 — 现状与变化

### 2.1 名词层

#### 现状

```typescript
// packages/opencode/src/util/bom.ts
export interface EncodingResult {
  text: string
  encoding: string    // 任意字符串，类型不严格
  bom: boolean
}

const UTF8_BOM = new Uint8Array([0xef, 0xbb, 0xbf])

function detectBom(buffer: Uint8Array): { encoding: string; bomLength: number } | null

export function detectEncoding(buffer: Uint8Array): string  // 返回 "utf8" | "utf16le" | "utf16be" | "gbk" | "gb18030"

export function decodeWithEncoding(buffer: Uint8Array): string  // 仅 gbk/latin1 走 iconv，其他都走 utf-8 TextDecoder

export const readFileWithEncoding = Effect.fn("Bom.readFileWithEncoding")(function* (fs, filePath) {
  const buffer = yield* fs.readFile(filePath)
  const encoding = detectEncoding(buffer)
  if (encoding === "utf8") {
    const result = split(new TextDecoder("utf-8", { ignoreBOM: true }).decode(buffer))
    return { text: result.text, encoding, bom: result.bom }
  }
  const text = iconv.decode(Buffer.from(buffer), encoding)  // utf16le/utf16be/gb18030 路径——iconv 支持但 BOM 没剥离
  return { text, encoding, bom: false }
})

function encodeText(text: string, encoding: string): Uint8Array {
  if (encoding === "utf8") return new TextEncoder().encode(text)
  return new Uint8Array(iconv.encode(text, encoding))
}

function encodeTextWithBom(text: string, encoding: string, bom: boolean): Uint8Array {
  const bytes = encodeText(text, encoding)
  if (!bom || encoding !== "utf8") return bytes  // ← 非 utf8 不写 BOM
  const result = new Uint8Array(UTF8_BOM.length + bytes.length)
  result.set(UTF8_BOM)
  result.set(bytes, UTF8_BOM.length)
  return result
}
```

**现状的 4 个具体问题**：

| # | 问题 | 触发场景 | 实际行为 |
|---|------|---------|---------|
| 1 | `decodeWithEncoding` 不认 gb18030 | GB18030 编码文件（无 BOM） | `detectEncoding` 返回 "gb18030"，但函数走 UTF-8 分支 → 乱码 |
| 2 | `decodeWithEncoding` 不认 utf16le/utf16be | UTF-16 LE 文件 | 走 UTF-8 分支 → 乱码（"你好" → "ä¸­æ–‡"） |
| 3 | `readFileWithEncoding` 写入路径不补 BOM | write/edit GB18030 / UTF-16 文件 | 调用方传 `bom: true`，但文件实际不含 BOM |
| 4 | 无失败回退 | iconv 抛错 / 文件损坏 | 整个 Effect 失败，edit/write 工具中断 |

#### 变化

**新增 Encoding 类型枚举**（取代松散字符串）：

```typescript
// packages/opencode/src/util/bom.ts
export type SupportedEncoding = "utf8" | "utf16le" | "utf16be" | "gbk" | "gb18030"

export const SUPPORTED_ENCODINGS: readonly SupportedEncoding[] = [
  "utf8", "utf16le", "utf16be", "gbk", "gb18030",
] as const

/** encoding → BOM 字节表（写入时用） */
const ENCODING_BOM: Record<SupportedEncoding, Uint8Array | null> = {
  utf8: new Uint8Array([0xef, 0xbb, 0xbf]),
  utf16le: new Uint8Array([0xff, 0xfe]),
  utf16be: new Uint8Array([0xfe, 0xff]),
  gbk: null,        // GBK 系不带 BOM
  gb18030: null,    // GB18030 默认不带 BOM（部分工具写 4 字节 0x84 0x31 0x95 0x33，但非标准）
}

/** 编码别名规范化（iconv-lite "utf-8" / "utf8" / "UTF-8" 都映射到 "utf8"） */
function normalizeEncoding(encoding: string): SupportedEncoding { ... }
```

**扩展 EncodingResult**（按 1.4-A 倾向 a）：

```typescript
export interface EncodingResult {
  text: string
  encoding: SupportedEncoding
  bom: boolean              // 文件原始是否含 BOM
  fallback?: {              // 仅当实际发生回退时存在
    reason: "decode-failed" | "encode-failed" | "unknown-encoding"
    fromEncoding: SupportedEncoding | "unknown"   // 原本想用的编码
    message: string
  }
}
```

**新增工具类型**（写入失败时）：

```typescript
export type WriteOutcome =
  | { ok: true; encoding: SupportedEncoding; bom: boolean }
  | { ok: false; error: string; encoding: SupportedEncoding }

export const writeFileWithEncoding = Effect.fn("Bom.writeFileWithEncoding")(function* (
  fs: AppFileSystem.Interface,
  filePath: string,
  text: string,
  options: { encoding: SupportedEncoding; bom?: boolean },
): Generator<...> {
  // ...
  // 失败时：抛 Effect 失败，错误信息含 encoding 和 iconv 错误
  // 成功时：返回 WriteOutcome 结构（保持 Effect 成功语义）
})
```

**重写 `decodeWithEncoding`** —— 内部分支重排（签名不变）：

```typescript
export function decodeWithEncoding(buffer: Uint8Array): string {
  const encoding = detectEncoding(buffer)
  // 走 iconv-lite 的编码（utf8 之外的都通过 iconv，避免两套解码路径）
  if (encoding === "utf8") {
    return new TextDecoder("utf-8", { ignoreBOM: true }).decode(buffer)
  }
  return iconv.decode(Buffer.from(buffer), encoding)  // gbk/gb18030/utf16le/utf16be 都走这条
}
```

**`detectBom` 行为不变** —— 已经识别 utf8/utf16le/utf16be BOM。GB18030 标准不带 BOM，无需扩展。

**`readFileWithEncoding` 调整**：

```typescript
export const readFileWithEncoding = Effect.fn("Bom.readFileWithEncoding")(function* (
  fs: AppFileSystem.Interface,
  filePath: string,
) {
  const buffer = yield* fs.readFile(filePath)
  const bom = detectBom(buffer)
  const rawEncoding = detectEncoding(buffer)
  const encoding = normalizeEncoding(rawEncoding)

  // 尝试主路径解码
  const primary = tryDecode(buffer, bom, encoding)

  if (primary.ok) {
    return { text: primary.text, encoding, bom: bom !== null, fallback: undefined }
  }

  // 主路径失败 → 回退到 UTF-8
  const fallbackText = new TextDecoder("utf-8", { ignoreBOM: true }).decode(buffer)
  Log.warn("Bom.readFileWithEncoding fallback", { filePath, encoding, reason: primary.reason })
  return {
    text: fallbackText,
    encoding: "utf8",
    bom: bom !== null,
    fallback: { reason: "decode-failed", fromEncoding: encoding, message: primary.message },
  }
})
```

**`writeFileWithEncoding` 调整**（写入失败 = Effect 失败，见 1.4-B 倾向 i）：

```typescript
export const writeFileWithEncoding = Effect.fn("Bom.writeFileWithEncoding")(function* (
  fs: AppFileSystem.Interface,
  filePath: string,
  text: string,
  options: { encoding: SupportedEncoding; bom?: boolean },
) {
  const encoding = normalizeEncoding(options.encoding)
  const wantBom = options.bom ?? false

  const result = yield* Effect.try({
    try: () => encodeTextWithBom(text, encoding, wantBom),
    catch: (e) => new WriteEncodingError(encoding, e instanceof Error ? e.message : String(e)),
  })

  yield* fs.writeWithDirs(filePath, result)
  return { ok: true, encoding, bom: wantBom && ENCODING_BOM[encoding] !== null } as const
})
```

**新增 `WriteEncodingError` 类型**：

```typescript
export class WriteEncodingError extends Error {
  readonly _tag = "WriteEncodingError"
  constructor(
    readonly encoding: SupportedEncoding,
    message: string,
  ) {
    super(`Failed to encode file with ${encoding}: ${message}`)
  }
}
```

**`encodeTextWithBom` 重写**（按 1.4-D 倾向 ii）：

```typescript
function encodeTextWithBom(text: string, encoding: SupportedEncoding, bom: boolean): Uint8Array {
  // 1. 编码
  const bytes = encoding === "utf8"
    ? new TextEncoder().encode(text)
    : new Uint8Array(iconv.encode(text, encoding))

  // 2. 按 encoding + bom 决定是否加 BOM
  const bomBytes = ENCODING_BOM[encoding]
  if (!bom || !bomBytes) return bytes

  const result = new Uint8Array(bomBytes.length + bytes.length)
  result.set(bomBytes)
  result.set(bytes, bomBytes.length)
  return result
}
```

### 2.2 编排层

#### 现状（Mermaid）

```mermaid
flowchart LR
    A[Caller: edit/write/File.read] --> B[Bom.readFileWithEncoding]
    B --> C{encoding == utf8?}
    C -- 是 --> D[TextDecoder + split]
    C -- 否 --> E[iconv.decode, bam=fasle]
    D --> F[EncodingResult]
    E --> F

    A2[Caller] --> G[Bom.writeFileWithEncoding]
    G --> H[encodeTextWithBom]
    H --> I{bom && utf8?}
    I -- 是 --> J[加 UTF-8 BOM]
    I -- 否 --> K[不写 BOM]
    J --> L[fs.writeWithDirs]
    K --> L
```

**关键编排缺陷**：
- 写入路径编码→BOM 仅认 utf8（节点 I 错误）
- 无 fallback 分支（iconv.decode 抛错 = 整个 Effect 失败）

#### 变化

```mermaid
flowchart LR
    A[Caller: edit/write/File.read] --> B[Bom.readFileWithEncoding]
    B --> C[fs.readFile 拿 buffer]
    C --> D[detectBom + detectEncoding]
    D --> E[tryDecode 试主路径]
    E -- ok --> F[EncodingResult + fallback undefined]
    E -- 异常 --> G[Fallback: TextDecoder utf-8 + 打 Log]
    G --> H[EncodingResult + fallback 标记]
    F --> I[Caller 检查 fallback 决定是否提示]
    H --> I

    A2[Caller] --> J[Bom.writeFileWithEncoding]
    J --> K[Effect.try encodeTextWithBom]
    K -- 成功 --> L[fs.writeWithDirs + WriteOutcome]
    K -- 抛 WriteEncodingError --> M[Effect 失败]
    M --> N[Caller 捕获 + 工具输出报错]
    L --> O[Caller 继续]
```

**关键编排变化**：

1. **读路径加 fallback**：`tryDecode` 包住主路径，iconv 抛错 / TextDecoder fatal 失败时回退到 UTF-8 解码，返回带 `fallback` 标记的 `EncodingResult`
2. **写路径保持 Effect 失败语义**：写错不让步，写入失败必须让 Effect 失败，调用方在工具层捕获
3. **Caller 侧处理**：
   - `edit.ts` / `write.ts`：捕获 `WriteEncodingError`，在工具输出中报错"文件无法以 {encoding} 编码写入，请检查编码设置或改用 UTF-8"
   - `file/index.ts:547-550`：把 `.catch(() => "")` 替换为"fallback 结果用 utf-8 解码 + Log warn + 不再吞错到空串"
4. **BOM 写入按 encoding**：`encodeTextWithBom` 不再限定 utf8 才有 BOM，按 `ENCODING_BOM` 表决定（utf8/utf16le/utf16be 写 BOM，gbk/gb18030 不写）

#### 现状 → 变化 列表

| 编排动作 | 现状 | 变化 |
|---------|------|------|
| 读 GBK 文件（无 BOM） | 走 iconv 正确 | 不变 |
| 读 GB18030 文件（无 BOM） | 走 UTF-8 乱码 | 走 iconv 正确 |
| 读 UTF-16 LE 文件 | 走 UTF-8 乱码 | 走 iconv 正确（BOM 自动剥离） |
| 读损坏 / 未知编码文件 | Effect 失败 | Effect 成功 + fallback utf8 + Log warn |
| 写 UTF-8 + bom=true | 写 UTF-8 BOM | 不变 |
| 写 GBK + bom=true | 不写 BOM（bug） | 仍不写（GBK 系标准无 BOM） |
| 写 GB18030 + bom=true | 不写 BOM | 仍不写（标准无 BOM） |
| 写 UTF-16 LE + bom=true | 不写 BOM（bug） | 写 UTF-16 LE BOM（`0xFF 0xFE`） |
| 写 UTF-16 BE + bom=true | 不写 BOM（bug） | 写 UTF-16 BE BOM（`0xFE 0xFF`） |
| 写 iconv 编码失败 | Effect 失败，工具中断 | Effect 失败 + WriteEncodingError 异常，工具层捕获后给清晰错误 |

### 2.3 挂载点清单

按"删了它 feature 是否消失"判据：

| # | 挂载点 | 位置 | 说明 |
|---|--------|------|------|
| 1 | `decodeWithEncoding` 支持 gb18030/utf16le/utf16be | `bom.ts:decodeWithEncoding` | 没这条 GB18030/UTF-16 文件直接乱码 |
| 2 | `readFileWithEncoding` fallback 路径 | `bom.ts:readFileWithEncoding` | 没这条 iconv 抛错时整个工具挂 |
| 3 | `writeFileWithEncoding` Effect 失败语义 | `bom.ts:writeFileWithEncoding` + `WriteEncodingError` | 没这条写入错误被吞 |
| 4 | `encodeTextWithBom` 按 encoding 选 BOM | `bom.ts:encodeTextWithBom` + `ENCODING_BOM` 表 | 没这条 UTF-16 写入丢 BOM |
| 5 | 调用方 fallback 处理 | `edit.ts`、`write.ts`、`file/index.ts:547-550` | 没了调用方不感知 fallback |

### 2.4 推进策略

按 paradigm 维度切片：

**第 1 步：扩展 Encoding 类型 + BOM 表 + detectEncoding 规范化（1-2 小时）**

- 新增 `SupportedEncoding` 类型 + `SUPPORTED_ENCODINGS` 常量 + `ENCODING_BOM` 映射
- 新增 `normalizeEncoding(encoding: string): SupportedEncoding` 工具函数
- 改 `detectEncoding` 返回类型签名为 `SupportedEncoding`（实现不变）
- 退出信号：typecheck 通过；新增 `encoding.test.ts` 单元测试覆盖 `normalizeEncoding`

**第 2 步：修正 decode / encode 路径（1-2 小时）**

- 改 `decodeWithEncoding` 内部实现（签名不变）
- 改 `encodeTextWithBom` 按 `ENCODING_BOM` 表选 BOM
- 新增 `tryDecode(buffer, bom, encoding)` 内部辅助函数（处理 BOM 剥离 + try/catch）
- 退出信号：原有 11 个 encoding.test.ts 全部通过；新增 4-6 个测试覆盖 GB18030 / UTF-16 LE / UTF-16 BE 解码与编码

**第 3 步：加 fallback + WriteEncodingError（2 小时）**

- 改 `readFileWithEncoding` 引入 fallback 分支
- 改 `writeFileWithEncoding` 引入 `Effect.try` 包装 + `WriteEncodingError`
- 扩展 `EncodingResult` 加 `fallback` 字段
- 退出信号：新增测试覆盖"读损坏文件 → fallback 标记 + UTF-8 内容"和"写非法编码 → Effect 失败带 WriteEncodingError"

**第 4 步：调用方 fallback 处理（1-2 小时）**

- 改 `edit.ts`：捕获 `WriteEncodingError`，在工具输出中返回编码错误提示
- 改 `write.ts`：同上
- 改 `file/index.ts:547-550`：把 `.catch(() => "")` 替换为"读 fallback 结果 + Log warn + 不吞错到空串"（详见现状注释行 547-550）
- 退出信号：typecheck 通过；手动测试用 `edit` 工具编辑损坏编码文件，工具输出含"编码回退"提示

**第 5 步：测试 + typecheck（1 小时）**

- 单元测试覆盖 GB18030 / UTF-16 LE / UTF-16 BE / fallback / WriteEncodingError 五类场景
- typecheck 跑通
- 退出信号：`bun test encoding.test.ts write-encoding.test.ts` 全绿

### 2.5 结构健康度与微重构

**评估对象一（文件级）：`packages/opencode/src/util/bom.ts`**

现状：141 行，含 BOM 工具、检测、解码、读写、同步六类职责。`split`/`join` 是历史遗留（只支持 utf8 BOM 文本），与本 feature 关系小。

**评估结论：不做文件级微重构**——文件体量在合理范围（< 200 行），本 feature 主要在现有函数内做实现替换 + 加新工具类型，**不引入新文件**。如果未来编码支持扩展到 Big5 / Shift-JIS 触发函数数量翻倍，再考虑拆 `bom-detect.ts` / `bom-codec.ts` / `bom-types.ts`。

**评估对象二（目录级）：`packages/opencode/src/util/`**

现状：通用工具目录，无相关编码类文件集中（只有 bom.ts 一个）。本 feature 不引入新文件。

**评估结论：不做目录级微重构**——单文件扩展，无目录拥挤问题。

**超出范围的观察**：

1. `decodeWithEncoding` 当前**纯函数**（同步、无 Effect 包装），但与 Effect-based 的 `readFileWithEncoding` 形成两种风格。本 feature 不统一（统一会扩大改动面），但建议 implement 阶段记录到 learning，后续 `cs-refactor` 处理
2. `split` / `join` 名字是 BOM 历史的产物（只针对 utf8 BOM），实际功能是 "strip / prepend U+FEFF"。建议未来重命名为 `stripBom` / `prependBom`，但**不在本 feature 改**——属于纯命名重构
3. iconv-lite 库版本需要确认是否含 GB18030 / utf16le / utf16be 完整支持——`package.json` 检查；如不支持需升级

---

## 第 3 节 — 验收契约

每条写成"输入 / 触发 → 期望可观察结果"，覆盖正常 + 边界 + 错误。

### 3.1 正常路径

| # | 输入 | 期望结果 |
|---|------|---------|
| 1 | 读 GB18030 文件（含中文，content 字节符合 GB18030） | `encoding === "gb18030"`，`text` 中文正确解码 |
| 2 | 读 UTF-16 LE BOM 文件（`0xFF 0xFE` 头） | `encoding === "utf16le"`，`bom === true`，`text` 中文正确解码 |
| 3 | 读 UTF-16 BE BOM 文件（`0xFE 0xFF` 头） | `encoding === "utf16be"`，`bom === true`，`text` 中文正确解码 |
| 4 | 读 GBK 文件（兼容 GB18030 超集） | `encoding === "gbk"`，`text` 中文正确解码（向下兼容，行为不变） |
| 5 | 写 GB18030 + `bom: false` | 文件字节不含 BOM |
| 6 | 写 UTF-16 LE + `bom: true` | 文件字节以 `0xFF 0xFE` 开头 |
| 7 | 写 UTF-16 BE + `bom: true` | 文件字节以 `0xFE 0xFF` 开头 |
| 8 | 写 UTF-8 + `bom: true` | 文件字节以 `0xEF 0xBB 0xBF` 开头（行为不变） |

### 3.2 边界路径

| # | 输入 | 期望结果 |
|---|------|---------|
| 9 | 读空文件（0 字节） | `encoding === "utf8"`，`text === ""`，`bom === false` |
| 10 | 读纯 ASCII 文件（无 BOM） | `encoding === "utf8"`（不触发 GBK 切换，行为不变） |
| 11 | 读含 UTF-8 BOM 文件 | `encoding === "utf8"`，`bom === true`，`text` 不含 BOM（行为不变） |
| 12 | 写空文本 + `bom: true` | 文件仅含 BOM 字节（无内容） |
| 13 | `normalizeEncoding("UTF-8")` / `"utf-8"` | 返回 `"utf8"` |
| 14 | `normalizeEncoding("GBK")` / `"gbk"` | 返回 `"gbk"` |
| 15 | `normalizeEncoding("未知编码")` | 返回 `"utf8"`（默认兜底） |

### 3.3 错误路径

| # | 输入 | 期望结果 |
|---|------|---------|
| 16 | 读损坏 GBK 文件（非法字节序列，iconv 抛错） | Effect 成功，`encoding === "utf8"`，`text` 含 U+FFFD 替换字符，`fallback` 字段存在 |
| 17 | 写非法 GBK 序列到 GBK 文件（iconv 抛错） | Effect 失败，抛 `WriteEncodingError`，错误信息含 encoding 和 iconv 错误 |
| 18 | `EditTool.execute` 触发写入 `WriteEncodingError` | 工具输出含"文件无法以 gbk 编码写入"提示，**不**让整个工具调用崩溃 |
| 19 | `WriteTool.execute` 触发写入 `WriteEncodingError` | 同上 |
| 20 | `File.read` 触发读取 fallback | 读出 UTF-8 内容（含替换字符），Log warn 有 "Bom.readFileWithEncoding fallback" 记录 |

### 3.4 范围守护（明确不做）

| # | 场景 | 期望 |
|---|------|------|
| 21 | `ConfigEncoding.getFileEncoding` 扩展名映射 | **不变**（仅 gbk/utf8） |
| 22 | `FileEncoding` Schema | **不变**（仅 "gbk" \| "utf8"） |
| 23 | Shift-JIS / EUC-KR / Big5 编码 | **不支持**（detectEncoding 不会返回） |
| 24 | `split` / `join` 名字 | **不变**（仍叫 split/join） |
| 25 | `decodeWithEncoding` 签名 | **不变**（同名同形，内部多支持 gb18030/utf16） |

### 3.5 现有测试不回归

- `packages/opencode/test/tool/encoding.test.ts` — 11 个原测试**全绿**
- `packages/opencode/test/tool/write-encoding.test.ts` — 24 个原测试**全绿**
- `bun typecheck` 在 `packages/opencode` 全绿

---

## 第 4 节 — 决策汇总（待 review 时核对）

| 决策点 | 倾向 | 备选 |
|-------|------|------|
| 1.4-A 失败回退 API 形态 | (a) EncodingResult 加 fallback 字段 | (b) 新增 *Safe 变体 (c) 联合类型 |
| 1.4-B 写入失败语义 | (i) Effect 失败（不静默回退） | (ii) 标记成功但不写 (iii) Effect 失败 + 建议 |
| 1.4-B 读取失败语义 | Effect 成功 + fallback 标记 + Log warn | (默认倾向，无备选) |
| 1.4-C UTF-16 解码路径 | (ii) 统一走 iconv | (i) TextDecoder |
| 1.4-D UTF-16 写入路径 | (ii) 按 encoding 走对应编码器 | (i) TextEncoder fallback |
| 1.4-E GB18030 暴露给用户 | (i) 仅内部能力 | (ii) 扩 Schema 暴露 |

---

## 附：相关文件

- `packages/opencode/src/util/bom.ts` — 主改动文件
- `packages/opencode/src/tool/edit.ts` — EditTool 加错误捕获
- `packages/opencode/src/tool/write.ts` — WriteTool 加错误捕获
- `packages/opencode/src/file/index.ts:547-550` — File.read 改 fallback 处理
- `packages/opencode/test/tool/encoding.test.ts` — 扩展测试
- `packages/opencode/test/tool/write-encoding.test.ts` — 不变（24 个原测试）
- `.codestable/requirements/encoding-support.md` — 需求依据
- `.codestable/compound/2026-05-05-learning-encoding-build-pitfalls.md` — 编码踩坑（GB18030 检测、API 稳定性）
- `.codestable/compound/2026-05-08-learning-shell-output-encoding-pitfalls.md` — 流式编码检测（不直接相关，仅作参考）
- `.codestable/features/2026-05-04-auto-detect-file-encoding/auto-detect-file-encoding-ff-note.md` — 前序 feature
- `.codestable/features/2026-05-08-new-file-encoding/new-file-encoding-ff-note.md` — 相关 feature
- `.codestable/features/2026-05-29-write-tool-encoding-param/write-tool-encoding-param-ff-note.md` — 相关 feature
