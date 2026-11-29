#!/usr/bin/env bash
# Builds the public résumé, site/resume.pdf, from the Resume repo's LaTeX source at a git ref. The header's contact
# line (phone and Gmail) becomes the email alias david@davidslayback.dev, which Cloudflare Email Routing forwards; the
# rest of the résumé is built unchanged. Needs Docker with the TeX Live image below (8.6 GB) and ~/repos/Resume.
#   bash scripts/resume-public.sh [ref]     # ref defaults to origin/resume-gauntlet-2026-10 (David's pick)
set -euo pipefail
cd "$(dirname "$0")/.."
repo="${RESUME_REPO:-$HOME/repos/Resume}"
ref="${1:-origin/resume-gauntlet-2026-10}"
image=texlive/texlive:TL2025-historic
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

git -C "$repo" fetch -q origin
git -C "$repo" archive "$ref" | tar -x -C "$tmp"
grep -q '^\\contacts{' "$tmp/DavidResume.tex" || { echo "no \\contacts line in DavidResume.tex at $ref" >&2; exit 1; }
sed -i 's/^\\contacts{.*}$/\\contacts{david@davidslayback.dev}/' "$tmp/DavidResume.tex"
docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$tmp":/work -w /work "$image" \
  latexmk -g -xelatex -interaction=nonstopmode DavidResume.tex >"$tmp/build.log" 2>&1 \
  || { tail -40 "$tmp/build.log" >&2; exit 1; }

text=$(pdftotext "$tmp/DavidResume.pdf" -)
if grep -q -i -E 'gmail|[0-9]{3}[^0-9]{1,3}[0-9]{3}[^0-9][0-9]{4}' <<<"$text"; then
  echo "private contact details survived the build" >&2
  exit 1
fi
grep -q 'david@davidslayback.dev' <<<"$text" || { echo "alias missing from the build" >&2; exit 1; }
cp "$tmp/DavidResume.pdf" site/resume.pdf
echo "site/resume.pdf from $ref ($(git -C "$repo" rev-parse --short "$ref")): $(pdfinfo site/resume.pdf | awk '/^Pages/ {print $2}') pages"
