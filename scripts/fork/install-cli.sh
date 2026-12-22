#!/bin/sh
set -eu

repo=$(CDPATH='' cd -- "$(dirname -- "$0")/../.." && pwd)
case ${HOME:?Set HOME to an absolute path} in
    /*) ;;
    *) printf '%s\n' 'HOME must be an absolute path' >&2; exit 2 ;;
esac
bin_dir=${CHROME_USE_INSTALL_DIR:-"$HOME/.local/bin"}
case $bin_dir in
    /*) ;;
    *) printf '%s\n' 'CHROME_USE_INSTALL_DIR must be an absolute path' >&2; exit 2 ;;
esac
if [ "$#" -gt 1 ]; then
    printf '%s\n' 'Usage: install-cli.sh [absolute-prebuilt-binary|--rollback]' >&2
    exit 2
fi

destination=$bin_dir/chrome-use
previous=$destination.previous
mkdir -p "$bin_dir"
staging=$(mktemp -d "$bin_dir/.chrome-use-cli.XXXXXXXX")
trap 'rm -rf "$staging"' EXIT
trap 'exit 1' HUP INT TERM

case ${1-} in
    --rollback)
        if [ ! -f "$previous" ]; then
            printf 'No previous version at %s\n' "$previous" >&2
            exit 1
        fi
        source_bin=$previous
        ;;
    /*) source_bin=$1 ;;
    '')
        cargo build --locked --release --manifest-path "$repo/cli/Cargo.toml" --target-dir "$repo/cli/target"
        source_bin=$repo/cli/target/release/chrome-use
        ;;
    *) printf '%s\n' 'Pass an absolute prebuilt binary path or --rollback' >&2; exit 2 ;;
esac

install -m 755 "$source_bin" "$staging/chrome-use"
for path in "$destination" "$previous"; do
    if [ -L "$path" ] || { [ -e "$path" ] && [ ! -f "$path" ]; }; then
        printf 'Expected a regular file at %s\n' "$path" >&2
        exit 1
    fi
done
if [ "${1-}" != --rollback ] && [ -f "$destination" ]; then
    install -m 755 "$destination" "$staging/previous"
    mv -f "$staging/previous" "$previous"
fi
mv -f "$staging/chrome-use" "$destination"
printf '%s\n' "$destination"
