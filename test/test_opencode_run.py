#!/usr/bin/env python3
"""
OpenCode 功能测试脚本
通过 pty 启动 opencode-cli run 命令测试各项功能
"""

import subprocess
import sys
import time
import threading
import queue
from pathlib import Path

# 配置
OPENCODE_VERSION = "1.14.44"
TEST_DIR = Path(r"d:\Users\bobowsh\AppData\Local\Temp\opencode-test3")
OPENCODE_CLI = Path(r"E:\work\opencode-src\packages\opencode\dist\opencode-windows-x64\bin\opencode.exe")
SERVER_PORT = "4120"

# 颜色
class Colors:
    GREEN = '\033[92m'
    RED = '\033[91m'
    YELLOW = '\033[93m'
    BLUE = '\033[94m'
    CYAN = '\033[96m'
    END = '\033[0m'
    CHECK = '[OK]'
    CROSS = '[X]'

def print_step(msg):
    print(f"[步骤] {msg}")

def print_success(msg):
    print(f"{Colors.GREEN}[成功]{Colors.END} {msg}")

def print_error(msg):
    print(f"{Colors.RED}[错误]{Colors.END} {msg}")

def print_info(msg):
    print(f"{Colors.YELLOW}[信息]{Colors.END} {msg}")

def print_test(name, passed):
    status = f"{Colors.GREEN}{Colors.CHECK}{Colors.END}" if passed else f"{Colors.RED}{Colors.CROSS}{Colors.END}"
    print(f"  {status} {name}")

# 注意: 这个脚本需要手动在终端中运行
# 因为 pty 工具只在 opencode 的 CLI 环境中可用
# 使用方法: 在 opencode 会话中用 pty_spawn 执行以下命令

def get_test_commands():
    """返回测试命令列表"""
    return {
        "version": [
            str(OPENCODE_CLI),
            "--version"
        ],
        "server": [
            str(OPENCODE_CLI),
            "serve",
            "--port", SERVER_PORT
        ],
        "new-file-encoding": [
            str(OPENCODE_CLI),
            "run",
            "--attach", f"http://127.0.0.1:{SERVER_PORT}",
            "--dir", str(TEST_DIR),
            "创建一个 test.cpp 文件，内容包含中文注释：// 这是一个测试程序"
        ],
        "auto-detect-file-encoding": [
            str(OPENCODE_CLI),
            "run",
            "--attach", f"http://127.0.0.1:{SERVER_PORT}",
            "--dir", str(TEST_DIR),
            "读取 test.cpp，然后在文件末尾添加：// 追加测试"
        ],
    }

def show_usage():
    """显示使用说明"""
    print(f"""
{Colors.CYAN}=== OpenCode 功能测试 ==={Colors.END}

本脚本定义了测试命令，需要在 opencode 的 pty 环境中执行。

{Colors.YELLOW}测试项目:{Colors.END}
  1. version         - 检查版本号
  2. server          - 测试服务器启动 (观察 offline-detect 信息)
  3. new-file-encoding  - 测试新建 .cpp 文件使用 GBK 编码
  4. auto-detect-file-encoding - 测试编辑 GBK 文件保持编码

{Colors.YELLOW}使用方法:{Colors.END}
  在 opencode 会话中执行以下 pty 命令：

  # 1. 先确保测试目录存在
  mkdir -p {TEST_DIR}

  # 2. 启动服务器 (观察是否有 [offline-detect] 信息)
  pty_spawn: {OPENCODE_CLI} serve --port {SERVER_PORT}

  # 3. 测试新建文件编码 (创建 cpp 文件后检测编码)
  #    命令: opencode run --attach http://127.0.0.1:{SERVER_PORT} --dir {TEST_DIR} "创建一个 test.cpp 文件"

  # 4. 测试自动检测编码 (编辑现有文件)
  #    命令: opencode run --attach http://127.0.0.1:{SERVER_PORT} --dir {TEST_DIR} "读取 test.cpp 并追加内容"

{Colors.YELLOW}验证编码方法 (在 Python 中):{Colors.END}
  import chardet
  with open('{TEST_DIR}/test.cpp', 'rb') as f:
      print(chardet.detect(f.read()))
""")

def main():
    print(f"""
{Colors.CYAN}=== OpenCode 功能测试脚本 ==={Colors.END}

由于需要使用 pty 工具启动 opencode-cli，请手动执行测试。

{Colors.YELLOW}可用的测试命令:{Colors.END}
""")

    commands = get_test_commands()
    for name, cmd in commands.items():
        print(f"  {name}:")
        print(f"    {\" \".join(cmd)}")
        print()

    show_usage()

if __name__ == "__main__":
    main()