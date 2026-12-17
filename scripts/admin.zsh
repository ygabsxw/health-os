#!/bin/zsh -f
set -eu
unsetopt xtrace
umask 077
case "${1:-}" in
 migrate|configure-app|rotate|revoke|backup|restore-empty) ;;
 *) print -u2 "Use migrate, rotate, revoke, backup ou restore-empty."; exit 1 ;;
esac
read -rs 'admin_url?URL direta do administrador do banco (oculta): '
print
print -r -- "$admin_url" | node scripts/admin.ts "$@"
unset admin_url
