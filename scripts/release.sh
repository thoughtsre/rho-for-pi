#!/usr/bin/env bash
# Release rho on GitHub. See docs/setup/releasing.md.
set -euo pipefail

usage="Usage: scripts/release.sh [patch | minor | major | <version>] [--dry-run]"
package=rho-for-pi.tgz
app=rho.dmg
# The keychain item with the credentials for notarising. See releasing.md.
profile=rho-notary

fail() {
  echo "error: $*" >&2
  exit 1
}

bump="patch"
dry_run=false
for arg in "$@"; do
  case $arg in
    --dry-run) dry_run=true ;;
    patch | minor | major | [0-9]*.[0-9]*.[0-9]*) bump=$arg ;;
    *) fail "$usage" ;;
  esac
done

cd "$(dirname "$0")/.."
repo=$PWD
[[ $(node --version) == "v$(<.nvmrc)" ]] || fail 'wrong Node version. Run "nvm use" first.'

identity=$(security find-identity -v -p codesigning |
  sed -n 's/.*"\(Developer ID Application: .*\)"$/\1/p' | head -1)
unsigned="The app isn't signed for other Macs, because your keychain has no Developer ID Application certificate.
macOS blocks it if a user downloads it in a browser, but not if install.sh installs it. See docs/setup/releasing.md."
[[ -n $identity ]] || printf 'warning: %s\n\n' "$unsigned" >&2
claude auth status >/dev/null 2>&1 || fail 'install Claude Code and sign in with "claude auth login" first. It writes the changelog.'
if ! $dry_run; then
  [[ -z $identity ]] ||
    xcrun notarytool history --keychain-profile "$profile" >/dev/null 2>&1 ||
    fail "Apple didn't accept the notarisation credentials \"$profile\". See docs/setup/releasing.md."
  [[ $(git branch --show-current) == main ]] || fail "switch to main first."
  [[ -z $(git status --porcelain) ]] || fail "commit or stash your changes first."
  gh auth status >/dev/null 2>&1 || fail 'sign in with "gh auth login" first.'
  git fetch --quiet --tags origin main
  git merge-base --is-ancestor FETCH_HEAD HEAD ||
    fail "GitHub has commits that you don't. Pull them first."
fi

# Work in a clone, so that a failure changes nothing here, and the release has
# only what is committed.
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
git clone --quiet "$repo" "$tmp/repo"
cd "$tmp/repo"
github=$(git -C "$repo" remote get-url --push origin)
git config user.name "$(git -C "$repo" config user.name)"
git config user.email "$(git -C "$repo" config user.email)"

npm ci --no-audit --no-fund
npm ci --prefix apps/desktop --no-audit --no-fund
# This includes the development tools, because they build the package and the app.
for folder in . apps/desktop; do
  npm audit --prefix "$folder" ||
    fail "npm audit didn't pass in $folder, so nothing was released."
done
npm run check
previous=$(git describe --tags --abbrev=0 2>/dev/null || true)
# A release that stopped halfway can have left a changelog commit.
notes=$(git log --reverse --invert-grep --grep='^Update the changelog for v' --format='- %s' "${previous:+$previous..}HEAD")
[[ -n $notes ]] || fail "nothing changed since $previous."

# Add the release to the changelog, and push that before anything is tagged.
tag=$(npm version "$bump" --no-git-tag-version)
git checkout --quiet -- .
scripts/update-changelog.sh "${tag#v}"
if ! git diff --quiet; then
  printf '\n'
  git --no-pager diff CHANGELOG.md
  git commit --quiet --message "Update the changelog for $tag" CHANGELOG.md
  if ! $dry_run; then
    printf '\n'
    read -r -p "Push main with this changelog to GitHub, then build $tag? [y/N] " answer
    [[ $answer == [yY] || $answer == [yY][eE][sS] ]] || fail "nothing was pushed or released."
    git push --quiet "$github" HEAD:refs/heads/main
    git -C "$repo" pull --quiet --ff-only origin main
  fi
fi
npm version "$bump" --message "Release v%s" >/dev/null

mkdir "$tmp/files"
mv "$(npm pack --silent)" "$tmp/files/$package"
cd "$tmp/files"
shasum -a 256 "$package" >"$package.sha256"

# Check that the package works on its own, outside the repo.
npm_config_prefix=$tmp/prefix npm install --global --ignore-scripts --no-audit --no-fund --silent "./$package"
[[ v$("$tmp/prefix/bin/rho" --version) == "$tag" ]] || fail "the package doesn't run."

# Build the app. A copy of the Node download saves time, and is checked again.
cd "$tmp/repo"
downloads=apps/desktop/src-tauri/bundle
mkdir -p "$downloads"
cp "$repo/$downloads"/node-v*.tar.gz "$downloads" 2>/dev/null || true
APPLE_SIGNING_IDENTITY=${identity:--} scripts/build-app.sh --dmg
built=apps/desktop/src-tauri/target/release/bundle
contents=$built/macos/rho.app/Contents
codesign --verify --deep --strict "$built/macos/rho.app"
[[ v$("$contents/MacOS/node" "$contents/Resources/rho/dist/cli/main.js" --version) == "$tag" ]] ||
  fail "the rho in the app doesn't run."
[[ v$(plutil -extract CFBundleShortVersionString raw "$contents/Info.plist") == "$tag" ]] ||
  fail "the app has the wrong version."
mv "$built"/dmg/*.dmg "$tmp/files/$app"
cd "$tmp/files"
if [[ -n $identity ]] && ! $dry_run; then
  # Apple checks the app, and the .dmg then carries the result.
  xcrun notarytool submit "$app" --keychain-profile "$profile" --wait
  xcrun stapler staple "$app" || fail "Apple didn't notarise the app, so nothing was released."
  spctl --assess --type open --context context:primary-signature "$app" ||
    fail "macOS would refuse to open $app, so nothing was released."
fi
shasum -a 256 "$app" >"$app.sha256"

printf '\n%s has these changes:\n%s\n\n' "$tag" "$notes"
[[ -n $identity ]] || printf 'warning: %s\n\n' "$unsigned" >&2
if $dry_run; then
  echo "This was a dry run, so nothing was released."
  exit
fi
read -r -p "Push main and release $tag on GitHub? [y/N] " answer
[[ $answer == [yY] || $answer == [yY][eE][sS] ]] || fail "nothing was released."

cd "$repo"
git -C "$tmp/repo" push --quiet --atomic "$github" HEAD:refs/heads/main "$tag"
git pull --quiet --ff-only --tags origin main
if ! gh release create "$tag" "$tmp/files"/* \
  --verify-tag --title "$tag" --notes "$notes"; then
  trap - EXIT
  fail "$tag is pushed, but has no release. Its files are in $tmp/files. Attach them all to a new release for $tag."
fi
