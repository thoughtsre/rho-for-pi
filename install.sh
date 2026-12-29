#!/bin/sh
# Install the rho command, or update it to the latest release:
#   curl -fsSL https://raw.githubusercontent.com/thoughtsre/rho-for-pi/main/install.sh | sh
# Install or update the macOS app instead:
#   curl -fsSL https://raw.githubusercontent.com/thoughtsre/rho-for-pi/main/install.sh | sh -s -- --app
# Set RHO_VERSION, such as 0.1.0, to install that release instead.
set -eu

RELEASES=https://github.com/thoughtsre/rho-for-pi/releases
PACKAGE=rho-for-pi.tgz
APP=rho.dmg
APP_ID=com.thoughtsre.rho
mounted=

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

# Download a file of the release, and check it.
download_checked() {
  echo "Downloading rho"
  download "$1"
  download "$1.sha256"
  shasum -a 256 -c "$1.sha256" >/dev/null 2>&1 ||
    fail "the download is damaged. Run this again."
}

cleanup() {
  [ -z "$mounted" ] || hdiutil detach -quiet -force "$tmp/dmg" || true
  rm -rf "$tmp"
}

# Everything runs from here, so half a download of this script does nothing.
main() {
  case "$#${1:-}" in
    0) install=install_command ;;
    1--app) install=install_app ;;
    *) fail "the only option is --app." ;;
  esac
  [ "$(uname -s)" = Darwin ] || fail "rho only supports macOS for now."
  # Unlike uname, this is also right in a terminal that runs under Rosetta.
  [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ] ||
    fail "rho needs a Mac with Apple silicon."
  if [ -n "${RHO_VERSION:-}" ]; then
    url=$RELEASES/download/v${RHO_VERSION#v}
  else
    url=$RELEASES/latest/download
  fi
  tmp=$(mktemp -d)
  trap cleanup EXIT
  # Not in the caller's folder, whose .npmrc could change how npm installs.
  cd "$tmp"
  $install
  has git || echo "rho also needs Git: run xcode-select --install"
  has sbx || echo "rho also needs sbx: https://docs.docker.com/sandboxes-cli/install/"
  echo "To start, $start"
}

install_command() {
  if ! has node || ! has npm; then
    fail "rho needs Node.js. Install it from https://nodejs.org, then run this again."
  fi
  download_checked "$PACKAGE"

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
  start='run "rho model add", then "rho init" in a project folder.'
}

# The value of a key in an app's Info.plist.
info() {
  plutil -extract "$2" raw "$1/Contents/Info.plist" 2>/dev/null
}

install_app() {
  # Only an administrator can write to /Applications.
  folder=/Applications
  [ -w "$folder" ] || folder=$HOME/Applications
  app=$folder/rho.app
  if [ -e "$app" ]; then
    [ "$(info "$app" CFBundleIdentifier)" = "$APP_ID" ] ||
      fail "$app is a different app, so rho wasn't installed."
    # A session in a terminal runs from the app's files too.
    ! pgrep -f "$app/Contents/MacOS/" >/dev/null ||
      fail "rho is open. Exit any Pi that it started, choose Quit rho in the menu bar, then run this again."
  fi

  download_checked "$APP"
  mkdir dmg
  hdiutil attach -quiet -nobrowse -readonly -mountpoint "$tmp/dmg" "$APP" ||
    fail "macOS couldn't open $APP."
  mounted=yes
  codesign --verify --deep --strict dmg/rho.app 2>/dev/null ||
    fail "the app in the download is damaged."
  wanted=$(info dmg/rho.app LSMinimumSystemVersion) || fail "the app in the download is damaged."
  [ "$(sw_vers -productVersion | cut -d. -f1)" -ge "${wanted%%.*}" ] ||
    fail "the rho app needs macOS $wanted or later."

  # Copy it first, so that a failure leaves the old app as it was.
  mkdir -p "$folder"
  new=$(mktemp -d "$folder/.rho-install.XXXXXX")
  if ! ditto dmg/rho.app "$new/rho.app"; then
    rm -rf "$new"
    fail "couldn't copy rho to $folder."
  fi
  if [ -e "$app" ] && ! mv "$app" "$new/old.app"; then
    rm -rf "$new"
    fail "couldn't replace $app. Delete it in Finder, then run this again."
  fi
  if ! mv "$new/rho.app" "$app"; then
    [ ! -e "$new/old.app" ] || mv "$new/old.app" "$app"
    rm -rf "$new"
    fail "couldn't put rho in $folder."
  fi
  rm -rf "$new"
  echo "Installed rho $(info "$app" CFBundleShortVersionString) in $folder"
  start="open rho from $folder."
}

main "$@"
