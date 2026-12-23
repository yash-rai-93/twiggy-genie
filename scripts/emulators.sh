#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ ! -x .cache/jre25/bin/java ]]; then
 mkdir -p .cache/jre25
 curl -fsSL --retry 2 'https://github.com/adoptium/temurin25-binaries/releases/download/jdk-25.0.5.1%2B2/OpenJDK25U-jre_x64_linux_hotspot_25.0.5.1_2.tar.gz' -o .cache/java.tar.gz
 echo '2edef9e4f81ec5ee426d023336d4cfbd7b4644e99884e7a73a6a867b70b17acf  .cache/java.tar.gz' | sha256sum -c -
 tar -xzf .cache/java.tar.gz -C .cache/jre25 --strip-components=1
fi
export JAVA_HOME="$PWD/.cache/jre25"
export PATH="$JAVA_HOME/bin:$PATH"
if [[ "${1:-}" == --setup ]]; then java --version; exit 0; fi
npx firebase emulators:exec --project demo-twiggy --only auth,firestore 'python3 -B infra/tests/test_gpt_setup.py && npm test'
