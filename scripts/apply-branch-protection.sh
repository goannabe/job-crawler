#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "Usage: GITHUB_TOKEN=... scripts/apply-branch-protection.sh [--dry-run] [owner/repo]" >&2
  echo "  owner/repo defaults to \$GITHUB_REPOSITORY, then to the origin remote." >&2
  exit 2
}

dry_run=0
repo="${GITHUB_REPOSITORY:-}"
for arg in "$@"; do
  case "$arg" in
    --dry-run) dry_run=1 ;;
    -h|--help) usage ;;
    */*) repo="$arg" ;;
    *) usage ;;
  esac
done

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
file="$root/.github/rulesets/main.json"

if [ -z "$repo" ]; then
  remote="$(git -C "$root" remote get-url origin 2>/dev/null || true)"
  repo="$(printf '%s' "$remote" | sed -E 's#^(git@github\.com:|https://github\.com/)##; s#\.git$##')"
fi
case "$repo" in
  */*) ;;
  *) echo "Could not work out owner/repo; pass it as an argument." >&2; exit 2 ;;
esac

name="$(node -e 'const r=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));if(!r.name||!Array.isArray(r.rules))process.exit(1);process.stdout.write(r.name)' "$file")" || {
  echo "Invalid ruleset file: $file" >&2
  exit 1
}

api="${GITHUB_API_URL:-https://api.github.com}/repos/$repo/rulesets"

if [ "$dry_run" -eq 1 ]; then
  echo "Dry run: ruleset \"$name\" from $file is valid."
  echo "Would list $api, then create or update the ruleset named \"$name\" on $repo."
  exit 0
fi

if [ -z "${GITHUB_TOKEN:-}" ]; then
  echo "GITHUB_TOKEN is not set. Use a token with Administration: write on $repo." >&2
  exit 2
fi

call() {
  printf 'header = "Authorization: Bearer %s"\n' "$GITHUB_TOKEN" | curl -sS --config - \
    -H "Accept: application/vnd.github+json" \
    -H "X-GitHub-Api-Version: 2022-11-28" \
    -w '\n%{http_code}' "$@"
}

split_response() {
  status="${1##*$'\n'}"
  body="${1%$'\n'*}"
}

response="$(call "$api?includes_parents=false&per_page=100")"
split_response "$response"
if [ "$status" != "200" ]; then
  echo "Listing rulesets failed (HTTP $status):" >&2
  echo "$body" >&2
  exit 1
fi

id="$(printf '%s' "$body" | node -e '
const rulesets = JSON.parse(require("fs").readFileSync(0, "utf8"));
const hit = rulesets.find((r) => r.name === process.argv[1]);
process.stdout.write(hit ? String(hit.id) : "");
' "$name")"

if [ -n "$id" ]; then
  method=PUT
  url="$api/$id"
else
  method=POST
  url="$api"
fi

response="$(call -X "$method" -H "Content-Type: application/json" --data-binary "@$file" "$url")"
split_response "$response"
case "$status" in
  200) echo "Ruleset \"$name\" updated on $repo (HTTP $status)." ;;
  201) echo "Ruleset \"$name\" created on $repo (HTTP $status)." ;;
  *)
    echo "Applying ruleset failed (HTTP $status):" >&2
    echo "$body" >&2
    exit 1
    ;;
esac
