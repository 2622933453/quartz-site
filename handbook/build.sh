#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
python3 -m pip install --target .deps -r requirements.txt
export PYTHONPATH="$PWD/.deps"
python3 build.py
python3 check.py
python3 api.py
node --check api.mjs
node --test tests/*.test.js
