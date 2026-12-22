#!/usr/bin/env bash
set -euo pipefail
# Linux x86_64 Codex Cloud utility. Authentication is always account-specific.
cd "$(dirname "$0")/.."
mkdir -p .cache
if [[ ! -x .cache/google-cloud-sdk/bin/gcloud ]]; then
 curl -fsSL --retry 2 https://dl.google.com/dl/cloudsdk/channels/rapid/downloads/google-cloud-cli-596.0.1-linux-x86_64.tar.gz -o .cache/gcloud.tar.gz
 echo "75a98e5fd27078170a9ad33ff87a630d1248595cacf91b464a9c341b2213de61  .cache/gcloud.tar.gz" | sha256sum -c -
 tar -xzf .cache/gcloud.tar.gz -C .cache
fi
.cache/google-cloud-sdk/bin/gcloud version
echo 'export PATH="$PWD/.cache/google-cloud-sdk/bin:$PATH"'
