#!/usr/bin/env bash
# Install a systemd user service on Bazzite that wakes your TV, switches to HDMI 1-4,
# sets TV volume (0-100), and optionally adjusts backlight from weather + sunset when HDMI is connected.
# Usage:
#   bash linux/tv-wake-install.sh <TV_IP> [HDMI 1-4, default 3] [VOL 0-100, default 40] [LAT] [LON]
#   bash linux/tv-wake-install.sh --status | --test | --remove
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WAKE_SCRIPT="$HERE/tv-wake.sh"
CONF_DIR="${CONF_DIR:-$HOME/.config/remotetv}"
ENV_FILE="$CONF_DIR/tv-wake.env"
UNIT_DIR="${UNIT_DIR:-$HOME/.config/systemd/user}"
UNIT_NAME="remotetv-wake.service"
UNIT_FILE="$UNIT_DIR/$UNIT_NAME"
WEATHER_SVC="remotetv-weather.service"
WEATHER_TIMER="remotetv-weather.timer"
WEATHER_SVC_FILE="$UNIT_DIR/$WEATHER_SVC"
WEATHER_TIMER_FILE="$UNIT_DIR/$WEATHER_TIMER"
STATE_FILE="$CONF_DIR/tv-brightness.state"
SYSTEMCTL="${SYSTEMCTL:-systemctl}"

case "${1:-}" in
  --status)
    [ -f "$ENV_FILE" ] && echo "Config: $ENV_FILE (present)" || echo "Config: missing"
    "$SYSTEMCTL" --user status "$UNIT_NAME" --no-pager || true
    "$SYSTEMCTL" --user status "$WEATHER_TIMER" --no-pager || true
    exit 0
    ;;
  --test)
    exec bash "$WAKE_SCRIPT" --force
    ;;
  --remove)
    "$SYSTEMCTL" --user disable --now "$UNIT_NAME" 2>/dev/null || true
    "$SYSTEMCTL" --user disable --now "$WEATHER_TIMER" 2>/dev/null || true
    rm -f "$UNIT_FILE" "$WEATHER_SVC_FILE" "$WEATHER_TIMER_FILE" "$ENV_FILE" "$STATE_FILE"
    "$SYSTEMCTL" --user daemon-reload || true
    echo "Removed $UNIT_NAME, $WEATHER_TIMER, and $ENV_FILE."
    exit 0
    ;;
  ""|-h|--help)
    echo "Usage: bash linux/tv-wake-install.sh <TV_IP> [HDMI 1-4] [VOL 0-100] [LAT] [LON]"
    echo "       bash linux/tv-wake-install.sh --status | --test | --remove"
    exit 2
    ;;
esac

TV_IP="$1"
TV_HDMI="${2:-3}"
TV_VOL="${3:-40}"
TV_LAT="${4:-}"
TV_LON="${5:-}"

if ! [[ "$TV_IP" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]]; then
  echo "Invalid IPv4 address: $TV_IP" >&2
  exit 2
fi
if ! [[ "$TV_HDMI" =~ ^[1-4]$ ]]; then
  echo "HDMI port must be 1, 2, 3 or 4." >&2
  exit 2
fi
if [ -n "$TV_VOL" ] && ! [[ "$TV_VOL" =~ ^([0-9]|[1-9][0-9]|100)$ ]]; then
  echo "Volume must be 0..100." >&2
  exit 2
fi
if [ -n "$TV_LAT" ] || [ -n "$TV_LON" ]; then
  if ! [[ "$TV_LAT" =~ ^-?[0-9]+(\.[0-9]+)?$ ]] || ! [[ "$TV_LON" =~ ^-?[0-9]+(\.[0-9]+)?$ ]]; then
    echo "Latitude and longitude must be numbers (e.g. 40.00 -70.00)." >&2
    exit 2
  fi
fi

mkdir -p "$CONF_DIR" "$UNIT_DIR"
{
  printf 'TV_IP=%s\n' "$TV_IP"
  printf 'TV_HDMI=%s\n' "$TV_HDMI"
  [ -n "$TV_VOL" ] && printf 'TV_VOL=%s\n' "$TV_VOL"
  [ -n "$TV_LAT" ] && printf 'TV_LAT=%s\n' "$TV_LAT"
  [ -n "$TV_LON" ] && printf 'TV_LON=%s\n' "$TV_LON"
} > "$ENV_FILE"
chmod 600 "$ENV_FILE"

cat > "$UNIT_FILE" <<EOF
[Unit]
Description=RemoteTv: wake TV, switch to HDMI $TV_HDMI, set volume and weather brightness
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/bin/env bash "$WAKE_SCRIPT"

[Install]
WantedBy=default.target
EOF

if [ -n "$TV_LAT" ] && [ -n "$TV_LON" ]; then
  cat > "$WEATHER_SVC_FILE" <<EOF
[Unit]
Description=RemoteTv: hourly weather/sunset TV brightness check
After=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/bin/env bash "$WAKE_SCRIPT" --brightness-only
EOF

  cat > "$WEATHER_TIMER_FILE" <<EOF
[Unit]
Description=RemoteTv: check TV weather brightness every 1 hour

[Timer]
OnBootSec=1h
OnUnitActiveSec=1h
Unit=$WEATHER_SVC

[Install]
WantedBy=timers.target
EOF
else
  "$SYSTEMCTL" --user disable --now "$WEATHER_TIMER" 2>/dev/null || true
  rm -f "$WEATHER_SVC_FILE" "$WEATHER_TIMER_FILE"
fi

"$SYSTEMCTL" --user daemon-reload
"$SYSTEMCTL" --user enable "$UNIT_NAME"
if [ -n "$TV_LAT" ] && [ -n "$TV_LON" ]; then
  "$SYSTEMCTL" --user enable --now "$WEATHER_TIMER"
fi
WEATHER_STATE="off"
[ -n "$TV_LAT" ] && WEATHER_STATE="on"
echo "Installed $UNIT_NAME (HDMI $TV_HDMI, vol ${TV_VOL:-unchanged}, hourly weather $WEATHER_STATE)."
echo "Test now with: bash linux/tv-wake-install.sh --test"
