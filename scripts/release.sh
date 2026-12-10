#!/usr/bin/env bash
# Builds a Developer ID-signed, Apple-notarized release:
#   - DMG + SHA-256 checksum for new installs (signed, notarized, stapled)
#   - Updater archive (.app.tar.gz) + minisign signature + latest.json
#
#   npm run release            build, sign, notarize, verify into dist/
#   npm run release:publish    all of the above, then create the GitHub release
#
# Requirements:
#   1. A "Developer ID Application" certificate in the login Keychain
#      (auto-detected when one is present, or pass APPLE_SIGNING_IDENTITY).
#   2. Apple notarization credentials via one of:
#      - Keychain profile: APPLE_NOTARY_PROFILE (default "zenblade-notary",
#        created once via `xcrun notarytool store-credentials "zenblade-notary"`).
#      - App Store Connect API key: APPLE_API_KEY, APPLE_API_ISSUER, APPLE_API_KEY_PATH.
#      - Apple ID: APPLE_ID, APPLE_PASSWORD (app-specific), APPLE_TEAM_ID.
#   3. Tauri updater private key (default ~/.tauri/zenblade-updater.key, or
#      TAURI_SIGNING_PRIVATE_KEY as a path or key string) and its password
#      (TAURI_SIGNING_PRIVATE_KEY_PASSWORD, or the login Keychain item
#      "zenblade-updater-key"). Keep both secret and backed up: installed apps
#      only accept updates signed with this key.
set -euo pipefail

repo_dir="$(cd "$(dirname "$0")/.." && pwd)"
cd "$repo_dir"

publish=false
[[ "${1:-}" == "--publish" ]] && publish=true

if [[ "$(uname -m)" != "arm64" ]]; then
  echo "Releases are built on Apple silicon (arm64) only." >&2
  exit 1
fi

version="$(node -p 'require("./package.json").version')"
tag="v${version}"
repo="edgetr/Zenblade-65-V2-MacOS-App"
notes="docs/releases/${tag}.md"
[[ -f "$notes" ]] || { echo "Missing release notes: $notes" >&2; exit 1; }

# 1. Resolve and validate the Developer ID Application signing identity.
if [[ -n "${APPLE_SIGNING_IDENTITY:-}" ]]; then
  if [[ "$APPLE_SIGNING_IDENTITY" == "-" ]] || ! security find-identity -v -p codesigning 2>/dev/null \
    | grep -F "$APPLE_SIGNING_IDENTITY" | grep -q "Developer ID Application:"; then
    echo "APPLE_SIGNING_IDENTITY must match a valid 'Developer ID Application' certificate in your Keychain." >&2
    exit 1
  fi
else
  dev_id_matches="$(security find-identity -v -p codesigning 2>/dev/null \
    | sed -n 's/.*"\(Developer ID Application:[^"]*\)".*/\1/p' || true)"
  if [[ -z "$dev_id_matches" ]]; then
    cat >&2 <<'EOF'
No valid "Developer ID Application" certificate found in Keychain.
Create and install one from Apple Developer (Certificates, Identifiers & Profiles ->
Developer ID Application) or via Xcode Settings -> Accounts -> Manage Certificates,
then verify with: security find-identity -v -p codesigning
EOF
    exit 1
  fi
  match_count="$(printf '%s\n' "$dev_id_matches" | wc -l | tr -d ' ')"
  if [[ "$match_count" -ne 1 ]]; then
    echo "Multiple 'Developer ID Application' certificates found; set APPLE_SIGNING_IDENTITY explicitly:" >&2
    printf '  %s\n' "$dev_id_matches" >&2
    exit 1
  fi
  APPLE_SIGNING_IDENTITY="$dev_id_matches"
fi
export APPLE_SIGNING_IDENTITY

# 2. Validate Apple notarization credentials before compiling.
notary_mode=""
notary_profile="${APPLE_NOTARY_PROFILE:-zenblade-notary}"
if [[ -n "${APPLE_API_KEY:-}" || -n "${APPLE_API_ISSUER:-}" || -n "${APPLE_API_KEY_PATH:-}" ]]; then
  if [[ -z "${APPLE_API_KEY:-}" || -z "${APPLE_API_ISSUER:-}" || -z "${APPLE_API_KEY_PATH:-}" ]]; then
    echo "Set all of APPLE_API_KEY, APPLE_API_ISSUER, and APPLE_API_KEY_PATH for API key notarization." >&2
    exit 1
  fi
  [[ -f "$APPLE_API_KEY_PATH" ]] || { echo "APPLE_API_KEY_PATH not found: $APPLE_API_KEY_PATH" >&2; exit 1; }
  export APPLE_API_KEY APPLE_API_ISSUER APPLE_API_KEY_PATH
  notary_mode="api_key"
elif [[ -n "${APPLE_ID:-}" || -n "${APPLE_PASSWORD:-}" || -n "${APPLE_TEAM_ID:-}" ]]; then
  if [[ -z "${APPLE_ID:-}" || -z "${APPLE_PASSWORD:-}" || -z "${APPLE_TEAM_ID:-}" ]]; then
    echo "Set all of APPLE_ID, APPLE_PASSWORD (app-specific password), and APPLE_TEAM_ID for Apple ID notarization." >&2
    exit 1
  fi
  export APPLE_ID APPLE_PASSWORD APPLE_TEAM_ID
  notary_mode="apple_id"
else
  if ! xcrun notarytool history --keychain-profile "$notary_profile" >/dev/null 2>&1; then
    cat >&2 <<EOF
Apple notarization credentials not found.
Either store a notarytool Keychain profile once:
  xcrun notarytool store-credentials "${notary_profile}" --apple-id "<email>" --team-id "<TEAM_ID>"
(or set APPLE_NOTARY_PROFILE to an existing profile),
or export APPLE_API_KEY + APPLE_API_ISSUER + APPLE_API_KEY_PATH,
or export APPLE_ID + APPLE_PASSWORD + APPLE_TEAM_ID.
EOF
    exit 1
  fi
  notary_mode="keychain_profile"
fi

# 3. Validate the Tauri updater minisign key and password.
export TAURI_SIGNING_PRIVATE_KEY="${TAURI_SIGNING_PRIVATE_KEY:-$HOME/.tauri/zenblade-updater.key}"
if [[ -z "${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}" ]]; then
  TAURI_SIGNING_PRIVATE_KEY_PASSWORD="$(security find-generic-password -a "$USER" -s zenblade-updater-key -w 2>/dev/null)" || {
    echo "Set TAURI_SIGNING_PRIVATE_KEY_PASSWORD or add the zenblade-updater-key Keychain item." >&2
    exit 1
  }
fi
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD
if [[ "$TAURI_SIGNING_PRIVATE_KEY" != *"untrusted comment"* && ! -f "$TAURI_SIGNING_PRIVATE_KEY" ]]; then
  echo "Updater signing key not found: $TAURI_SIGNING_PRIVATE_KEY" >&2
  exit 1
fi

notary_auth_args() {
  case "$notary_mode" in
    api_key)
      printf '%s\n' --key "$APPLE_API_KEY_PATH" --key-id "$APPLE_API_KEY" --issuer "$APPLE_API_ISSUER"
      ;;
    apple_id)
      printf '%s\n' --apple-id "$APPLE_ID" --password "$APPLE_PASSWORD" --team-id "$APPLE_TEAM_ID"
      ;;
    keychain_profile)
      printf '%s\n' --keychain-profile "$notary_profile"
      ;;
  esac
}

notarize_and_check() {
  local target="$1"
  local auth_args=()
  while IFS= read -r arg; do
    auth_args+=("$arg")
  done < <(notary_auth_args)

  echo "Submitting $(basename "$target") to Apple notary service..."
  local result
  result="$(xcrun notarytool submit "$target" "${auth_args[@]}" --wait --output-format json)"
  local parsed
  parsed="$(node -e '
    const data = JSON.parse(process.argv[1]);
    console.log(`${data.status || "Unknown"}\t${data.id || ""}`);
  ' "$result")"
  local status="${parsed%%$'\t'*}"
  local submission_id="${parsed#*$'\t'}"
  if [[ "$status" != "Accepted" ]]; then
    echo "Apple notarization failed for $(basename "$target") (status=${status}, id=${submission_id})." >&2
    if [[ -n "$submission_id" ]]; then
      xcrun notarytool log "$submission_id" "${auth_args[@]}" >&2 || true
    fi
    exit 1
  fi
  echo "Notarization accepted for $(basename "$target") (id=${submission_id})."
}

verify_app_bundle() {
  local app_path="$1"
  codesign --verify --deep --strict "$app_path"
  local info
  info="$(codesign -dv --verbose=2 "$app_path" 2>&1)"
  grep -q "Authority=Developer ID Application:" <<<"$info" || {
    echo "App is not signed with Developer ID Application: $app_path" >&2
    exit 1
  }
  grep -Eq "flags=.*runtime" <<<"$info" || {
    echo "App is missing Hardened Runtime: $app_path" >&2
    exit 1
  }
  xcrun stapler validate "$app_path"
  spctl --assess --type execute -vv "$app_path"
}

bundle="src-tauri/target.nosync/release/bundle"
app="$bundle/macos/Zenblade.app"
dmg="$bundle/dmg/Zenblade_${version}_aarch64.dmg"
updater_tar="$bundle/macos/Zenblade.app.tar.gz"
updater_sig="${updater_tar}.sig"
rm -rf "$bundle"   # never ship a stale artifact from an earlier build

echo "Building and signing Zenblade ${version} with ${APPLE_SIGNING_IDENTITY}..."
npm run build:icons

if [[ "$notary_mode" == "keychain_profile" ]]; then
  # Tauri's built-in notarizer only reads env-var credentials; when using a
  # notarytool Keychain profile, build + sign the app and DMG, notarize the
  # DMG (which notarizes both the DMG and the signed .app inside), staple both,
  # and then create and minisign the stapled updater archive.
  npx --no-install tauri build --bundles app,dmg
  [[ -d "$app" ]] || { echo "Missing $app" >&2; exit 1; }
  [[ -f "$dmg" ]] || { echo "Missing $dmg" >&2; exit 1; }

  codesign --force --timestamp --sign "$APPLE_SIGNING_IDENTITY" "$dmg"
  notarize_and_check "$dmg"
  xcrun stapler staple -v "$dmg"
  xcrun stapler staple -v "$app"

  COPYFILE_DISABLE=1 tar -czf "$updater_tar" -C "$bundle/macos" Zenblade.app
  if [[ "$TAURI_SIGNING_PRIVATE_KEY" == *"untrusted comment"* ]]; then
    npx --no-install tauri signer sign --app-version "$version" "$updater_tar"
  else
    env -u TAURI_SIGNING_PRIVATE_KEY npx --no-install tauri signer sign \
      --app-version "$version" -f "$TAURI_SIGNING_PRIVATE_KEY" "$updater_tar"
  fi
else
  # With API key or Apple ID env vars, Tauri signs, notarizes, and staples
  # Zenblade.app before creating both the updater archive and the DMG.
  npx --no-install tauri build --bundles app,dmg \
    --config '{"bundle":{"createUpdaterArtifacts":true}}'
  [[ -d "$app" ]] || { echo "Missing $app" >&2; exit 1; }
  [[ -f "$dmg" ]] || { echo "Missing $dmg" >&2; exit 1; }

  # Sign, notarize, and staple the DMG itself so Gatekeeper accepts it offline.
  codesign --force --timestamp --sign "$APPLE_SIGNING_IDENTITY" "$dmg"
  notarize_and_check "$dmg"
  xcrun stapler staple -v "$dmg"
fi

# 4. Verify signatures, Hardened Runtime, notarization tickets, and Gatekeeper.
verify_app_bundle "$app"
codesign --verify --strict "$dmg"
xcrun stapler validate "$dmg"
spctl --assess --type open --context context:primary-signature -vv "$dmg"

# The update archive must contain a signed, stapled bundle that Gatekeeper accepts.
check_dir="$(mktemp -d /tmp/zenblade-release-check.XXXXXX)"
trap 'rm -rf "$check_dir"' EXIT
tar -xzf "$updater_tar" -C "$check_dir"
verify_app_bundle "$check_dir/Zenblade.app"
# requireSignedVersion: the signature's trusted comment must carry this version.
base64 -D -i "$updater_sig" | grep -q "version:${version}" || \
  base64 -D -i "$updater_sig" | grep -q "\"version\":\"${version}\"" || \
  { echo "Update signature does not record version ${version}" >&2; base64 -D -i "$updater_sig" | sed -n '3p' >&2; exit 1; }

artifact="Zenblade-${version}-arm64.dmg"
update="Zenblade-${version}-arm64.app.tar.gz"

mkdir -p dist
rm -f "dist/$artifact" "dist/$artifact.sha256" "dist/$update" "dist/$update.sig" dist/latest.json
cp "$dmg" "dist/$artifact"
cp "$updater_tar" "dist/$update"
cp "$updater_sig" "dist/$update.sig"
hdiutil verify "dist/$artifact" >/dev/null
(cd dist && shasum -a 256 "$artifact" > "$artifact.sha256")

# Installed apps read this manifest from the newest release.
node - "$version" "$tag" "$repo" "$notes" "dist/$update" <<'NODE'
const fs = require("fs");
const [version, tag, repo, notesFile, update] = process.argv.slice(2);
const notes = fs.readFileSync(notesFile, "utf8")
  .split("\n").filter((line) => !line.startsWith("#")).join("\n").trim();
const manifest = {
  version,
  notes,
  pub_date: new Date().toISOString(),
  platforms: {
    "darwin-aarch64": {
      signature: fs.readFileSync(`${update}.sig`, "utf8").trim(),
      url: `https://github.com/${repo}/releases/download/${tag}/${update.split("/").pop()}`,
    },
  },
};
fs.writeFileSync("dist/latest.json", `${JSON.stringify(manifest, null, 2)}\n`);
NODE

echo "Signed & notarized release ready in dist/: $artifact, $update, latest.json"

if $publish; then
  gh release create "$tag" \
    "dist/$artifact" "dist/$artifact.sha256" "dist/$update" "dist/$update.sig" dist/latest.json \
    --repo "$repo" --title "Zenblade ${version}" --notes-file "$notes" --latest
  echo "Published $tag"
fi
