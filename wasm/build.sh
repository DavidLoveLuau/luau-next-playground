#!/usr/bin/env bash
set -e
node "$(dirname "$0")/../scripts/build-wasm.mjs"
