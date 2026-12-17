#!/bin/zsh -f
# Keep the key out of argv, shell history, environment and files.
set -eu
[[ -t 0 && $# == 2 ]] || { print -u2 'Uso em terminal local: zsh -f scripts/garmin.zsh AAAA-MM-DD rota'; exit 2; }
read -rs 'key?Personal API Key (entrada oculta): '
print -u2
print -rn -- "$key" | node scripts/poc/cli.ts garmin "$1" "$2"
