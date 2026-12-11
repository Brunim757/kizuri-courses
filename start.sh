#!/data/data/com.termux/files/usr/bin/bash
# Mantém o bot no ar; se cair, reinicia em 5s.
cd "$(dirname "$0")" || exit 1
while true; do
  echo "[start] $(date '+%H:%M:%S') subindo o bot"
  node src/index.js
  echo "[start] caiu (código $?). reiniciando em 5s..."
  sleep 5
done
