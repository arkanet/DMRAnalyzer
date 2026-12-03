#!/bin/sh
cd "$(dirname "$0")" || exit 1
if command -v python3 >/dev/null 2>&1; then
    python3 -m dmranalyzer
else
    echo "Installa Python 3.10 o successivo, poi riapri questo file."
    read -r answer
fi
