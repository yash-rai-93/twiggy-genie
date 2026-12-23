#!/usr/bin/env bash
# Verify a short-lived, empty table. Never place an order or print a bearer.
set -euo pipefail
set +x
[[ $1 =~ ^https://[a-z0-9.-]+\.run\.app$ ]] || exit 1
url=$1/api
token=$(curl -fsS --max-time 20 "$url/auth/guest" --json '{}' | jq -er '.token | select(type=="string" and length>0)')
api() {
  local path=$1
  shift
  printf 'Authorization: Bearer %s\n' "$token" |
    curl -fsS --max-time 20 -H @- "$url/$path" "$@"
}
trap 'api auth/logout --json "{}" >/dev/null' EXIT
api state | jq -e '.groups_enabled==true' >/dev/null
menu=$(api suggestions --json '{}')
if jq -e '.weather.condition | IN("rain","heat","other")' <<<"$menu" >/dev/null; then
  echo 'Fresh city weather received.'
else
  echo 'Weather unavailable. Using mealtime picks. Check the deployed adapter and provider.' >&2
fi
body=$(jq -ce '{name:"Demo",budget:500,restaurant_id:(first(.offers[] | select(.eligible)) | .restaurant_id)} | select(.restaurant_id)' <<<"$menu")
id=$(api groups --json "$body" | jq -er 'select(.phase=="open" and .total==0) | .id | select(test("^[a-f0-9-]{36}$"))')
api "groups/$id" | jq -e --arg id "$id" '.id==$id and .phase=="open" and .total==0' >/dev/null
echo 'Verified group creation and readback without checkout.'
