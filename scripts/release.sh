#!/usr/bin/env bash
# Release rho on GitHub. See docs/setup/releasing.md.
set -euo pipefail

usage="Usage: scripts/release.sh [patch | minor | major | <version>] [--dry-run]"
package=rho-for-pi.tgz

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

if ! $dry_run; then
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
git config user.name "$(git -C "$repo" config user.name)"
git config user.email "$(git -C "$repo" config user.email)"

npm ci --no-audit --no-fund
# This includes the development tools, because they build the package.
npm audit || fail "npm audit didn't pass, so nothing was released."
npm run check
previous=$(git describe --tags --abbrev=0 2>/dev/null || true)
notes=$(git log --reverse --format='- %s' "${previous:+$previous..}HEAD")
[[ -n $notes ]] || fail "nothing changed since $previous."
tag=$(npm version "$bump" --message "Release v%s")

mkdir "$tmp/files"
mv "$(npm pack --silent)" "$tmp/files/$package"
cd "$tmp/files"
shasum -a 256 "$package" >"$package.sha256"

# Check that the package works on its own, outside the repo.
npm_config_prefix=$tmp/prefix npm install --global --ignore-scripts --no-audit --no-fund --silent "./$package"
[[ v$("$tmp/prefix/bin/rho" --version) == "$tag" ]] || fail "the package doesn't run."

printf '\n%s has these changes:\n%s\n\n' "$tag" "$notes"
if $dry_run; then
  echo "This was a dry run, so nothing was released."
  exit
fi
read -r -p "Push main and release $tag on GitHub? [y/N] " answer
[[ $answer == [yY] || $answer == [yY][eE][sS] ]] || fail "nothing was released."

cd "$repo"
git -C "$tmp/repo" push --quiet --atomic "$(git remote get-url --push origin)" HEAD:refs/heads/main "$tag"
git pull --quiet --ff-only --tags origin main
if ! gh release create "$tag" "$tmp/files/$package" "$tmp/files/$package.sha256" \
  --verify-tag --title "$tag" --notes "$notes"; then
  trap - EXIT
  fail "$tag is pushed, but has no release. Its files are in $tmp/files. Attach both to a new release for $tag."
fi
