# Justfile for toolway (macOS launchd service + local CLI binaries)

service_label := "io.github.bdombro.toolway.server"

_:
  @just --list

# Build the web assets in apps/web which are served by apps/api
build:
  bun --filter @toolway/web build

# Install the CLI binaries and macOS launchd service
install: install-service

# Install toolway binaries into ~/.local/bin
install-bin: build
  mkdir -p ~/.local/bin
  ln -sf "$PWD"/bin/toolway "$PWD"/bin/toolway-add "$PWD"/bin/toolway-server ~/.local/bin/

# Install and start the API server as a macOS launchd user agent (starts at login)
install-service: install-bin
  mkdir -p ~/Library/LaunchAgents ~/Library/Logs
  @printf '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict>\n  <key>Label</key>\n  <string>%s</string>\n  <key>ProgramArguments</key>\n  <array>\n    <string>/bin/zsh</string>\n    <string>-c</string>\n    <string>[ -f "%s/.env" ] &amp;&amp; { set -a; . "%s/.env"; set +a; }; exec "%s" --cwd "%s/apps/api" src/index.ts</string>\n  </array>\n  <key>WorkingDirectory</key>\n  <string>%s/apps/api</string>\n  <key>RunAtLoad</key>\n  <true/>\n  <key>KeepAlive</key>\n  <true/>\n  <key>StandardOutPath</key>\n  <string>%s/Library/Logs/toolway-server.log</string>\n  <key>StandardErrorPath</key>\n  <string>%s/Library/Logs/toolway-server.log</string>\n</dict>\n</plist>\n' \
    "{{service_label}}" "$PWD" "$PWD" "$(command -v bun)" "$PWD" "$PWD" "$HOME" "$HOME" \
    > ~/Library/LaunchAgents/{{service_label}}.plist
  launchctl bootout "gui/$(id -u)/{{service_label}}" 2>/dev/null || true
  launchctl bootstrap "gui/$(id -u)" ~/Library/LaunchAgents/{{service_label}}.plist
  launchctl kickstart -k "gui/$(id -u)/{{service_label}}"
  toolway open

# Open the web app in the default browser
open:
  toolway open

# Bump version, update CHANGELOG.md, commit, tag, and push
release *ARGS:
  bun scripts/release.ts {{ARGS}}

# Restart the launchd service
restart:
  launchctl kickstart -k "gui/$(id -u)/{{service_label}}"

# Capture light and dark overview screenshots for README
screenshots:
  bun --no-env-file --filter @toolway/web build
  bun --no-env-file apps/api/src/scripts/screenshot.ts

# Start the installed launchd service
start:
  launchctl bootstrap "gui/$(id -u)" ~/Library/LaunchAgents/{{service_label}}.plist

# Stop the launchd service until it is started again or the next login
stop:
  launchctl bootout "gui/$(id -u)/{{service_label}}"

# Uninstall the service and CLI symlinks, preserving database and .env data
uninstall:
  if launchctl print "gui/$(id -u)/{{service_label}}" >/dev/null 2>&1; then launchctl bootout "gui/$(id -u)/{{service_label}}"; fi
  rm -f ~/Library/LaunchAgents/{{service_label}}.plist ~/.local/bin/toolway ~/.local/bin/toolway-add ~/.local/bin/toolway-server

# Rebuild web assets and restart the macOS launchd service
update: build restart

alias web := open
