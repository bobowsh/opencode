---
doc_type: requirement
slug: encoding-support
pitch: opencode 知道你的文件是 GBK 还是 UTF-8，读对、写对、不乱码
status: current
last_reviewed: 2026-05-23
implemented_by: []
tags: [encoding, gbk, windows, chinese]
---

# Windows 中文编码支持

## 用户故事

- 作为一个在 Windows 上用 Visual Studio 写 C++ 的开发者，我希望 opencode 打开 .cpp 文件时中文不是乱码，而不是每次都要手动指定编码。
- 作为一个维护遗留项目的开发，我希望编辑保存后文件编码不变成 UTF-8（否则编译会报编码警告），而是保持原来的 GBK。
- 作为一个在 cmd 里跑 bat 脚本的人，我希望输出里的中文正常显示，而不是"������"这种乱码。
- 作为一个项目管理员，我希望给整组人配好默认编码规则，新文件自动按项目规范走，而不是每次手写"保存为 GBK"。

## 为什么需要

Windows 中文环境历史上有两套编码在打架：UTF-8 是新世界的标准，GBK/GB2312 是几十年来 Windows 中文软件的默认编码。大部分 C++ 项目（尤其是 Visual Studio 系的 .sln/.vcxproj）和传统 bat 脚本都沿用 GBK。opencode 如果只认 UTF-8，就会把 GBK 文件读成乱码，编辑后改写成 UTF-8 破坏编译环境，shell 输出也看不明白。

## 怎么解决

opencode 读文件时先看文件头（BOM）再试探解码——如果按 UTF-8 读出来乱码就自动切到 GBK 试。写文件时记住原文件的编码，不改动。新建文件时按文件后缀名自动选编码（.cpp→GBK、.txt→UTF-8 这样）。shell 输出也同理，一行一行地看内容对不对，高位字节多就切 GBK。用户或管理员还能在配置文件里自己加规则。

## 边界

- 只认 UTF-8、UTF-16（带 BOM）和 GBK/GB2312/GB18030。其他编码（Shift-JIS、EUC-KR 等）不处理。
- 编码检测是试探性的，纯 ASCII 内容（没有高位字节时）不会触发 GBK 切换——纯 ASCII 在哪里都一样。
- 只在文件读写、编辑、shell 输出时做编码处理。聊天、日志等其他通道不改。
- shell 编码检测依赖字节分布特征，短输出可能不够判断，长输出保证准确。
- 新建文件的编码映射表有内置默认值，用户配置可以覆盖但不支持每个目录不同规则。
