#!/usr/bin/env bash
# 安装 macOS LaunchAgent：登录后自动启动「心跳调度」，进程退出自动拉起。
#
# 用法：
#   bash scripts/launchd/install.sh            # 安装并启动
#   bash scripts/launchd/install.sh --uninstall # 卸载
#
# 说明：
# - 固定使用当前 shell 里的 node 绝对路径（Homebrew / nvm 均可，安装时确定）；
# - 日志写到 app/data/logs/；
# - Mac 休眠时任务不会执行：常驻场景建议接电源并 `sudo pmset -a sleep 0`
#   （或临时用 `caffeinate -dimsu` 防止休眠）。
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
NODE_BIN="$(command -v node || true)"
PLIST_NAME="com.heartbeat.scheduler"
PLIST_PATH="$HOME/Library/LaunchAgents/${PLIST_NAME}.plist"

if [[ "${1:-}" == "--uninstall" ]]; then
  launchctl unload "$PLIST_PATH" 2>/dev/null || true
  rm -f "$PLIST_PATH"
  echo "已卸载：$PLIST_PATH"
  exit 0
fi

if [[ -z "$NODE_BIN" ]]; then
  echo "找不到 node，请先安装 Node.js（brew install node）" >&2
  exit 1
fi
NODE_BIN="$(cd "$(dirname "$NODE_BIN")" && pwd)/$(basename "$NODE_BIN")"

mkdir -p "$HOME/Library/LaunchAgents" "$APP_DIR/data/logs"

cat > "$PLIST_PATH" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${PLIST_NAME}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${NODE_BIN}</string>
    <string>${APP_DIR}/src/main.ts</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${APP_DIR}</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>10</integer>
  <key>StandardOutPath</key>
  <string>${APP_DIR}/data/logs/heartbeat.out.log</string>
  <key>StandardErrorPath</key>
  <string>${APP_DIR}/data/logs/heartbeat.err.log</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
</dict>
</plist>
PLIST

launchctl unload "$PLIST_PATH" 2>/dev/null || true
launchctl load "$PLIST_PATH"

echo "已安装并启动：$PLIST_PATH"
echo "控制台：http://127.0.0.1:4173"
echo "日志：tail -f $APP_DIR/data/logs/heartbeat.out.log"
echo "卸载：bash $APP_DIR/scripts/launchd/install.sh --uninstall"
