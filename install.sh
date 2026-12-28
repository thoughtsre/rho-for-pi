#!/bin/sh
# Install rho, or update it to the latest release:
#   curl -fsSL https://raw.githubusercontent.com/thoughtsre/rho-for-pi/main/install.sh | sh
# Set RHO_VERSION, such as 0.1.0, to install that release instead.
set -eu

RELEASES=https://github.com/thoughtsre/rho-for-pi/releases
PACKAGE=rho-for-pi.tgz

fail() {
  echo "error: $*" >&2
  exit 1
}

has() {
  command -v "$1" >/dev/null 2>&1
}

download() {
  curl --proto '=https' --tlsv1.2 -fsSL -o "$tmp/$1" "$url/$1" ||
    fail "couldn't download $url/$1"
}

# Everything runs from here, so half a download of this script does nothing.
main() {
  [ "$(uname -s)" = Darwin ] || fail "rho only supports macOS for now."
  # Unlike uname, this is also right in a terminal that runs under Rosetta.
  [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ] ||
    fail "rho needs a Mac with Apple silicon."
  if ! has node || ! has npm; then
    fail "rho needs Node.js. Install it from https://nodejs.org, then run this again."
  fi

  if [ -n "${RHO_VERSION:-}" ]; then
    url=$RELEASES/download/v${RHO_VERSION#v}
  else
    url=$RELEASES/latest/download
  fi
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  # Not in the caller's folder, whose .npmrc could change how npm installs.
  cd "$tmp"
  echo "Downloading rho"
  download "$PACKAGE"
  download "$PACKAGE.sha256"
  shasum -a 256 -c "$PACKAGE.sha256" >/dev/null 2>&1 ||
    fail "the download is damaged. Run this again."

  tar -xzf "$PACKAGE" package/package.json
  # shellcheck disable=SC2016 # JavaScript, not shell variables
  node -e '
    const { engines } = JSON.parse(require("fs").readFileSync("package/package.json", "utf8"));
    const wanted = engines.node.replace(">=", "");
    const [a, b] = [process.versions.node, wanted].map((v) => v.split(".").map(Number));
    const i = a.findIndex((part, at) => part !== b[at]);
    if (i !== -1 && a[i] < b[i]) {
      console.error(`error: rho needs Node.js ${wanted} or later, but this is ${process.versions.node}.`);
      process.exit(1);
    }
  ' || exit 1

  npm install --global --ignore-scripts --no-audit --no-fund --loglevel=error "./$PACKAGE" ||
    fail "npm couldn't install rho. If it had no permission, use a Node.js from nvm or Homebrew instead of sudo."

  bin=$(npm prefix --global)/bin
  echo "Installed rho $("$bin/rho" --version)"
  if [ "$(command -v rho)" != "$bin/rho" ]; then
    echo "Your shell doesn't find this rho yet. Put $bin first in your PATH."
  fi
  has git || echo "rho also needs Git: run xcode-select --install"
  has sbx || echo "rho also needs sbx: https://docs.docker.com/sandboxes-cli/install/"
  echo 'To start, run "rho model add", then "rho init" in a project folder.'
}

main
