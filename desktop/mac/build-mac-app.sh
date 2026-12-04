#!/usr/bin/env bash
# Jarvis Desktop (macOS) — 一键构建独立 .app 应用（内置 Python 后端资源与 React 控制台）。
#
# 用法：
#   ./desktop/mac/build-mac-app.sh            # 构建桌面端 .app
#   ./desktop/mac/build-mac-app.sh --install  # 构建并安装到 /Applications/Jarvis Desktop.app
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DESKTOP_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
DAEMON_DIR="${DESKTOP_DIR}/daemon"
WEB_DIR="${DESKTOP_DIR}/web"
TAURI_DIR="${DESKTOP_DIR}/src-tauri"
APP_NAME="Jarvis Desktop.app"
BUNDLE_APP="${TAURI_DIR}/target/release/bundle/macos/${APP_NAME}"
INSTALL_APP="/Applications/${APP_NAME}"

INSTALL=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --install) INSTALL=1; shift ;;
    --help|-h)
      sed -n '2,8p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
      exit 0 ;;
    *) echo "未知参数: $1" >&2; exit 2 ;;
  esac
done

say() { printf '\033[1;34m[build-mac-app]\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m[build-mac-app]\033[0m %s\n' "$*" >&2; exit 1; }

export PATH="${HOME}/.cargo/bin:${PATH}"

command -v cargo >/dev/null 2>&1 || die "未找到 cargo，请先安装 Rust 工具链（https://rustup.rs）。"
command -v npm >/dev/null 2>&1 || die "未找到 npm，请先安装 Node.js。"
command -v npx >/dev/null 2>&1 || die "未找到 npx，请先安装 Node.js。"
[[ -x /usr/bin/python3 ]] || die "未找到系统 /usr/bin/python3。"

# 1. 确保 desktop/daemon/.venv 与 pip 就绪
VENV_PY="${DAEMON_DIR}/.venv/bin/python"
VENV_PIP="${DAEMON_DIR}/.venv/bin/pip"
if [[ ! -x "${VENV_PY}" ]]; then
  say "创建 Python 虚拟环境 desktop/daemon/.venv …"
  /usr/bin/python3 -m venv "${DAEMON_DIR}/.venv"
fi
[[ -x "${VENV_PIP}" ]] || die "未找到 ${VENV_PIP}"

# 2. 构建控制台前端
say "构建控制台前端 desktop/web/dist …"
(
  cd "${WEB_DIR}"
  if [[ ! -d node_modules ]]; then
    npm install --no-audit --no-fund
  fi
  npm run build
)
[[ -f "${WEB_DIR}/dist/index.html" ]] || die "未生成 ${WEB_DIR}/dist/index.html"

# 3. 构建 Tauri macOS .app
say "构建 Tauri macOS .app …"
(
  cd "${TAURI_DIR}"
  npx --yes @tauri-apps/cli@^2 build --bundles app
)
[[ -d "${BUNDLE_APP}" ]] || die "未找到构建产物：${BUNDLE_APP}"

# 4. 将后端源码、运行期依赖与前端静态资源打入 .app/Contents/Resources/
RESOURCES_DIR="${BUNDLE_APP}/Contents/Resources"
say "注入运行资源到 ${RESOURCES_DIR} …"

rm -rf "${RESOURCES_DIR}/daemon" "${RESOURCES_DIR}/web" "${RESOURCES_DIR}/site-packages"
mkdir -p "${RESOURCES_DIR}/daemon" "${RESOURCES_DIR}/web" "${RESOURCES_DIR}/site-packages"

cp -R "${DAEMON_DIR}/app" "${RESOURCES_DIR}/daemon/app"
cp -R "${WEB_DIR}/dist" "${RESOURCES_DIR}/web/dist"

"${VENV_PIP}" install \
  --no-cache-dir \
  --target "${RESOURCES_DIR}/site-packages" \
  --only-binary=cryptography \
  "fastapi>=0.110,<1.0" \
  "uvicorn>=0.27,<1.0" \
  "cryptography>=42,<50" \
  "segno>=1.5,<2" \
  "httpx>=0.27,<1.0"

find "${RESOURCES_DIR}/daemon" "${RESOURCES_DIR}/site-packages" \
  \( -name "__pycache__" -o -name "*.pyc" -o -name "*.pyo" \) -exec rm -rf {} + 2>/dev/null || true

# 5. 对内置资源执行独立冒烟测试
say "对内置后端资源执行独立冒烟测试 …"
SMOKE_HOME="/tmp/jarvis-bundle-smoke"
SMOKE_PORT=17899
rm -rf "${SMOKE_HOME}"
mkdir -p "${SMOKE_HOME}"
SMOKE_PID=""
cleanup_smoke() {
  if [[ -n "${SMOKE_PID}" ]]; then
    pkill -P "${SMOKE_PID}" 2>/dev/null || true
    if kill -0 "${SMOKE_PID}" 2>/dev/null; then
      kill "${SMOKE_PID}" 2>/dev/null || true
      wait "${SMOKE_PID}" 2>/dev/null || true
    fi
  fi
  rm -rf "${SMOKE_HOME}"
}
trap cleanup_smoke EXIT

(
  cd "${RESOURCES_DIR}/daemon"
  PYTHONPATH="${RESOURCES_DIR}/site-packages" \
  JARVIS_DESKTOP_HOME="${SMOKE_HOME}" \
  JARVIS_DESKTOP_PORT="${SMOKE_PORT}" \
  PYTHONUNBUFFERED=1 \
    exec /usr/bin/python3 -m app >"${SMOKE_HOME}/stdout.log" 2>&1
) &
SMOKE_PID=$!

SMOKE_OK=0
for _ in $(seq 1 40); do
  if curl -fsS --max-time 2 "http://127.0.0.1:${SMOKE_PORT}/api/v1/health" >/dev/null 2>&1; then
    SMOKE_OK=1
    break
  fi
  if ! kill -0 "${SMOKE_PID}" 2>/dev/null; then
    break
  fi
  sleep 0.25
done
if [[ "${SMOKE_OK}" -ne 1 ]]; then
  cat "${SMOKE_HOME}/stdout.log" 2>/dev/null || true
  die "内置后端资源冒烟测试失败，未能响应 /api/v1/health"
fi

ROOT_BODY="$(curl -fsS --max-time 4 "http://127.0.0.1:${SMOKE_PORT}/")"
if echo "${ROOT_BODY}" | grep -q "not_built"; then
  die "内置后端未能正确加载控制台前端（返回了 not_built）"
fi
if ! echo "${ROOT_BODY}" | grep -qi "<html"; then
  die "内置后端根路径未返回 HTML 页面"
fi
say "内置后端冒烟测试通过。"
kill "${SMOKE_PID}" 2>/dev/null || true
wait "${SMOKE_PID}" 2>/dev/null || true
SMOKE_PID=""

# 6. Ad-hoc 签名与严格校验
say "执行 ad-hoc 签名并校验 …"
codesign --force --deep --sign - "${BUNDLE_APP}"
codesign --verify --deep --strict "${BUNDLE_APP}"
say "构建完成：${BUNDLE_APP}"

# 7. 可选安装到 /Applications/
if [[ "${INSTALL}" -eq 1 ]]; then
  say "安装到 ${INSTALL_APP} …"
  rm -rf "${INSTALL_APP}"
  ditto "${BUNDLE_APP}" "${INSTALL_APP}"
  codesign --verify --deep --strict "${INSTALL_APP}"
  say "已安装到 ${INSTALL_APP}"
fi
