#!/usr/bin/env bash
# Build the desktop app for Apple silicon. See docs/setup/releasing.md.
# Set APPLE_SIGNING_IDENTITY to sign it for other Macs.
set -euo pipefail

usage="Usage: scripts/build-app.sh [--debug] [--dmg]"

fail() {
  echo "error: $*" >&2
  exit 1
}

options=()
bundles=app
for arg in "$@"; do
  case $arg in
    --debug) options+=(--debug) ;;
    --dmg) bundles=app,dmg ;;
    *) fail "$usage" ;;
  esac
done

cd "$(dirname "$0")/.."
repo=$PWD
node_version=$(<.nvmrc)
[[ $(uname -sm) == "Darwin arm64" ]] || fail "this needs a Mac with Apple silicon."
[[ $(node --version) == "v$node_version" ]] || fail 'wrong Node version. Run "nvm use" first.'
export PATH=$HOME/.cargo/bin:$PATH
command -v cargo >/dev/null || fail "Rust isn't installed. See docs/setup/requirements.md."

# The app comes with this Node. After changing .nvmrc, take the new checksum
# from https://nodejs.org/dist/v<version>/SHASUMS256.txt.
node_checksum=6de622de10ad1bd66a25d6d5d9cef09aafc9b9985a79e83dfa0d52f0c93be406
bundle=$repo/apps/desktop/src-tauri/bundle
node_name=node-v$node_version-darwin-arm64
archive=$bundle/$node_name.tar.gz
mkdir -p "$bundle"
if [[ ! -f $archive ]]; then
  curl -fsSL --output "$archive.part" "https://nodejs.org/dist/v$node_version/$node_name.tar.gz"
  mv "$archive.part" "$archive"
fi
if ! echo "$node_checksum  $archive" | shasum -a 256 --check --status; then
  rm "$archive"
  fail "the Node download doesn't match its checksum in scripts/build-app.sh."
fi

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
tar -xzf "$archive" -C "$tmp" "$node_name/bin/node" "$node_name/LICENSE"
mv "$tmp/$node_name/bin/node" "$bundle/node-aarch64-apple-darwin"

# The app has the same files as the package that install.sh installs, because
# "rho wizard" copies them into its sandbox.
npm run build
npm pack --silent --pack-destination "$tmp" >/dev/null
tar -xzf "$tmp"/*.tgz -C "$tmp"
rm -rf "$bundle/rho"
mv "$tmp/package" "$bundle/rho"

# Most of these licenses ask for their text to come with the app.
mv "$tmp/$node_name/LICENSE" "$bundle/rho/LICENSE-node"
rust=$(cd apps/desktop/src-tauri && rustc --print sysroot)
cp "$rust/share/doc/rust/COPYRIGHT-library.html" "$bundle/rho/LICENSE-rust.html"
node scripts/third-party-licenses.ts >"$bundle/rho/THIRD-PARTY-LICENSES.txt"

# "-" signs without a certificate, for this Mac. macOS then has the same limits
# for the app as in a release. CI stops Tauri from opening Finder for the .dmg.
export APPLE_SIGNING_IDENTITY=${APPLE_SIGNING_IDENTITY:--} CI=true
cd apps/desktop
npm run tauri -- build --bundles "$bundles" --config src-tauri/tauri.bundle.conf.json ${options[@]+"${options[@]}"}
