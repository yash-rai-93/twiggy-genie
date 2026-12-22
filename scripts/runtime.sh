#!/usr/bin/env bash
# Source from the repository root in Codex Cloud. Leave global Node untouched.
twiggy_select_runtime() {
  local version target temp
  version=$(<.nvmrc) || return 1
  if [[ $(node --version 2>/dev/null) == "v$version" && $(npm --version) == 11.21.3 ]]; then
    return 0
  fi
  if [[ $version != 24.24.0 || $(uname -sm) != "Linux x86_64" ]]; then
    echo 'Install the Node version in .nvmrc for this platform.' >&2
    return 1
  fi
  target="$PWD/.cache/node-$version"
  if [[ ! -x $target/bin/node ]]; then
    mkdir -p .cache || return 1
    temp=$(mktemp -d "$PWD/.cache/runtime.XXXXXXXX") || return 1
    (
      trap 'rm -rf -- "$temp"' EXIT
      cd "$temp" || exit 1
      curl -fsSL --retry 3 "https://nodejs.org/dist/v$version/node-v$version-linux-x64.tar.xz" -o node.tar.xz || exit 1
      echo 'e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17  node.tar.xz' | sha256sum -c - || exit 1
      mkdir runtime || exit 1
      tar -xJf node.tar.xz --strip-components=1 -C runtime || exit 1
      mv -T runtime "$target"
    ) || return 1
  fi
  export PATH="$target/bin:$PATH"
  [[ $(node --version) == "v$version" && $(npm --version) == 11.21.3 ]]
}
twiggy_select_runtime
