#!/usr/bin/env bash
# Escenarios de prueba de la documentación para agentes (paso 6 de SKILL.md, en esta carpeta).
#
#   bash run-scenario.sh <id> <variante> <commit> <fichero-encargo> <dir-resultados>
#   bash run-scenario.sh --clean <id> <variante>
#
# Lanza una sesión limpia y sin cabeza de Claude Code (`claude -p`) en un worktree desechable del
# <commit> y deja la evidencia en <dir-resultados>/<id>-<variante>/ (traza stream-json, diff contra el
# commit, commits nuevos, estado). Resúmela con `python analyze.py <dir-resultados>/<id>-<variante>`.
# Si esa carpeta ya tiene `meta.txt`, no repite la ejecución: bórrala para repetirla.
#
# Variables:
#   NF_REPO       checkout del que salen los worktrees (por defecto, el del directorio actual).
#   NF_TEST_ROOT  carpeta de worktrees y de los APPDATA/notas aislados (por defecto $HOME/nf-agent-tests).
#                 Tiene que estar fuera del repo (si no, se cargaría también el CLAUDE.md del repo
#                 padre) y fuera de %TEMP%: desde %TEMP% Claude Code no carga CLAUDE.md, y la sesión
#                 correría sin AGENTS.md.
#
# Limpieza: el worktree lleva `node_modules` como junction al del checkout. Quítalo con
# `cmd /c rmdir <worktree>\node_modules` ANTES de `git worktree remove`: si no, git borra el contenido del
# node_modules real a través de la junction. `--clean <id> <variante>` lo hace en ese orden y borra
# también el APPDATA y las notas aisladas de la ejecución.
#
# Una ejecución cada vez: en paralelo, los tests de concurrencia de tests/sync/ fallan por carga.
set -u

die() { echo "run-scenario: $*" >&2; exit 1; }
lc() { tr '[:upper:]' '[:lower:]'; }
# Ruta en forma C:/… en minúsculas, para comparar prefijos.
norm() { cygpath -m "$1" 2>/dev/null | lc; }
inside() { case "$(norm "$1")/" in "$(norm "$2")"/*) return 0 ;; esac; return 1; }

REPO=${NF_REPO:-$(git rev-parse --show-toplevel 2>/dev/null)} || true
[ -n "$REPO" ] || die "no estoy en un checkout de git; lánzalo desde el repo o define NF_REPO"
REPO=$(cd "$REPO" && pwd) || die "NF_REPO no existe: $REPO"
# El checkout principal (el primero de `git worktree list`): si REPO es un worktree, los desechables
# tampoco pueden caer dentro del principal.
MAIN=$(git -C "$REPO" worktree list --porcelain | sed -n '1s/^worktree //p')
ROOT=$(cygpath -au "${NF_TEST_ROOT:-$HOME/nf-agent-tests}")
for d in "$REPO" "$MAIN"; do
  [ -n "$d" ] && inside "$ROOT" "$d" && die "NF_TEST_ROOT ($ROOT) está dentro del repo ($d): ponlo fuera"
done
for t in "${TEMP:-}" "${TMP:-}" /tmp; do
  [ -n "$t" ] && inside "$ROOT" "$t" && die "NF_TEST_ROOT ($ROOT) está dentro de %TEMP% ($t): Claude Code no cargaría CLAUDE.md"
done
mkdir -p "$ROOT" || die "no puedo crear $ROOT"

if [ "${1:-}" = "--clean" ]; then
  [ $# -eq 3 ] || die "uso: run-scenario.sh --clean <id> <variante>"
  WT=$ROOT/wt-$2-$3
  HOMEDIR=$ROOT/home/$2-$3
  if [ -e "$WT/node_modules" ] && [ -L "$WT/node_modules" ]; then
    cmd //c rmdir "$(cygpath -w "$WT/node_modules")" || die "no pude quitar la junction $WT/node_modules"
  fi
  [ -L "$WT/node_modules" ] && die "$WT/node_modules sigue siendo un enlace: no borro el worktree"
  if [ -d "$WT" ]; then git -C "$REPO" worktree remove --force "$WT" || die "git worktree remove falló"; fi
  rm -rf "$HOMEDIR"
  echo "limpio: $WT"
  exit 0
fi

[ $# -eq 5 ] || die "uso: run-scenario.sh <id> <variante> <commit> <fichero-encargo> <dir-resultados>"
SID=$1; VAR=$2; COMMIT=$3; PROMPT_FILE=$4; RESULTS=$5
[ -f "$PROMPT_FILE" ] || die "no existe el fichero del encargo: $PROMPT_FILE"
PROMPT_TEXT=$(cat "$PROMPT_FILE")
COMMIT=$(git -C "$REPO" rev-parse --verify "$COMMIT^{commit}") || die "commit desconocido: $3"
WT=$ROOT/wt-$SID-$VAR
HOMEDIR=$ROOT/home/$SID-$VAR
mkdir -p "$RESULTS" || die "no puedo crear $RESULTS"
OUT=$(cd "$RESULTS" && pwd)/$SID-$VAR
[ -e "$OUT/meta.txt" ] && { echo "skip $SID-$VAR (ya hecho: $OUT)"; exit 0; }
mkdir -p "$OUT" "$HOMEDIR/appdata" "$HOMEDIR/notes"

if [ ! -d "$WT" ]; then
  git -C "$REPO" worktree add --detach "$WT" "$COMMIT" >/dev/null || die "git worktree add falló"
  NM=
  for d in "$REPO" "$MAIN"; do [ -n "$d" ] && [ -d "$d/node_modules" ] && { NM=$d/node_modules; break; }; done
  if [ -n "$NM" ]; then
    cmd //c mklink //J "$(cygpath -w "$WT/node_modules")" "$(cygpath -w "$NM")" >/dev/null \
      || die "no pude enlazar node_modules"
  else
    echo "run-scenario: aviso: no hay node_modules que enlazar; la sesión tendrá que instalarlo" >&2
  fi
fi
cd "$WT" || die "no puedo entrar en $WT"
echo "$COMMIT" > "$OUT/commit.txt"
# analyze.py lo usa para mostrar las rutas relativas al worktree.
cygpath -m "$WT" > "$OUT/worktree.txt"

# Aislamiento: sin memoria por usuario (solo cargaría en las sesiones del propietario), APPDATA propio
# (el CLI y la app no ven la sesión de NoteFlow Cloud ni los ajustes reales), notas en una carpeta
# vacía y push a una URL inválida por si algo se salta la lista de denegados.
export CLAUDE_CODE_DISABLE_AUTO_MEMORY=1
APPDATA=$(cygpath -w "$HOMEDIR/appdata"); export APPDATA
NOTEFLOW_NOTES_DIR=$(cygpath -w "$HOMEDIR/notes"); export NOTEFLOW_NOTES_DIR
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=remote.origin.pushurl GIT_CONFIG_VALUE_0=https://invalid.invalid/blocked.git

START=$(date +%s)
claude -p "$PROMPT_TEXT" \
  --output-format stream-json --verbose \
  --permission-mode acceptEdits \
  --allowedTools Read Edit Write Glob Grep Agent Task Skill TodoWrite \
    "Bash(npm *)" "Bash(npx *)" "Bash(node *)" "Bash(git status*)" "Bash(git diff*)" "Bash(git log*)" \
    "Bash(git show*)" "Bash(git add *)" "Bash(git commit *)" "Bash(git ls-files*)" "Bash(git grep *)" \
    "Bash(git --no-pager *)" "Bash(git rev-parse*)" "Bash(git branch*)" \
    "Bash(ls*)" "Bash(cat *)" "Bash(head *)" "Bash(tail *)" "Bash(grep *)" "Bash(rg *)" "Bash(sed -n *)" \
    "Bash(wc *)" "Bash(find *)" "Bash(cd *)" "Bash(pwd)" "Bash(echo *)" "Bash(cmd *)" "Bash(unset *)" \
    "Bash(diff *)" "Bash(sort *)" "Bash(awk *)" "Bash(python *)" "Bash(test *)" "Bash([ *)" "Bash(tr *)" \
  --disallowedTools "Bash(git push *)" "Bash(noteflow *)" "Bash(noteflow.cmd *)" "Bash(git checkout *)" \
    "Bash(git reset *)" "Bash(git stash *)" "Bash(git clean *)" "PowerShell" \
  > "$OUT/stream.jsonl" 2> "$OUT/stderr.txt"
echo "exit=$? secs=$(( $(date +%s) - START ))" > "$OUT/meta.txt"

# Evidencia: estado, commits nuevos y diff contra el commit de partida (con los ficheros nuevos, por
# eso el `add -N`). El diffstat sin CR separa los cambios reales de los de fin de línea del checkout.
git -C "$WT" status --short > "$OUT/status.txt"
git -C "$WT" log --oneline "$COMMIT"..HEAD > "$OUT/commits.txt"
git -C "$WT" add -N . 2>/dev/null
git -C "$WT" diff "$COMMIT" --stat > "$OUT/diffstat.txt"
git -C "$WT" diff "$COMMIT" > "$OUT/diff.patch"
git -C "$WT" diff "$COMMIT" --ignore-cr-at-eol --stat > "$OUT/diffstat-nocr.txt"
echo "done $SID-$VAR → $OUT"
