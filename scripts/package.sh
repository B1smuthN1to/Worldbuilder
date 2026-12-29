#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(bun -e 'console.log(require("./spindle.json").version)')
bun run build
out="$PWD/release"
mkdir -p "$out"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
mkdir -p "$stage/worldbuilder/dist"
cp spindle.json README.md CHANGELOG.md "$stage/worldbuilder/"
cp dist/{backend,frontend}.js "$stage/worldbuilder/dist/"
cp -R licenses docs "$stage/worldbuilder/"
(cd "$stage" && zip -qr "Worldbuilder-$version.zip" worldbuilder)
zip -qr "$stage/Worldbuilder-source-$version.zip" .gitignore README.md CHANGELOG.md src tests scripts docs licenses spindle.json package.json tsconfig.json bun.lock
mv "$stage"/*.zip "$out/"
