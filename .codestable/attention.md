# Attention

> CodeStable 技能启动必读的项目注意事项

本文件记录每次 CodeStable 技能启动时 AI 必须知道的项目级硬约束。

## 编译 / 运行

- （由项目 owner 填入）

## 测试命令

- （由项目 owner 填入）

## 目录禁区

- （由项目 owner 填入）

## 凭证规则

- （由项目 owner 填入）

## 其他

- （后续用 `cs-note` 一条条追加）

## 编译命令

<!-- cs-note managed: 用 cs-note 维护 -->

编译产物名为 `opencode-cli`（在 packages/opencode），打包安装程序在 packages/desktop-tauri。

```
set BUN_CONFIG_VERIFY_SSL=0&&set NODE_TLS_REJECT_UNAUTHORIZED=0&&bun install --ignore-scripts --verbose
set OPENCODE_VERSION=1.15.3.00 && bun run --cwd packages/opencode script/generate.ts && bun run --cwd packages/opencode script/build-node.ts && bun run --cwd packages/opencode build --single --skip-embed-web-ui --skip-install
bun run --cwd packages/desktop-tauri tauri build
```

注意：cmd 中 set 的有效期只限同一行（用 && 连接），每行都需重新 set。`OPENCODE_VERSION` 不设则自动生成 dev 版本号。

- `bun install` 必须加 `--linker hoisted`，否则 bun 会把 transitive deps 存在虚拟存储里，vite/rollup 无法解析（如 `d3-*`、`dagre`、`dompurify`）