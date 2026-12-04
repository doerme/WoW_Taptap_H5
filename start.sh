#!/bin/sh
# macOS / Linux 启动脚本：3D 版必须走 http，不能 file:// 直开
# 运行时按顺序找：node -> python3 -> python；都失败才提示安装
cd "$(dirname "$0")" || exit 1
PORT="${1:-8123}"

RUN=""
if command -v node >/dev/null 2>&1; then
  RUN="node serve.js $PORT"
elif command -v python3 >/dev/null 2>&1; then
  RUN="python3 -m http.server $PORT --bind 127.0.0.1"
elif command -v python >/dev/null 2>&1; then
  RUN="python -m http.server $PORT --bind 127.0.0.1"
fi

if [ -z "$RUN" ]; then
  echo "没找到 Node.js 或 Python，请先安装其中一个："
  echo "  https://nodejs.org/   或系统自带的 python3"
  exit 1
fi

echo "启动本地服务器：http://127.0.0.1:$PORT/"
$RUN &
server_pid=$!
sleep 1

if command -v open >/dev/null 2>&1; then
  open "http://127.0.0.1:$PORT/"
elif command -v xdg-open >/dev/null 2>&1; then
  xdg-open "http://127.0.0.1:$PORT/"
else
  echo "浏览器请手动打开：http://127.0.0.1:$PORT/"
fi

trap 'kill $server_pid 2>/dev/null' INT TERM
wait $server_pid
