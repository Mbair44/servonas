#!/usr/bin/env bash
set -euo pipefail
: "${PHASE3A_TEST_DATABASE_URL:?Set an empty disposable local phase3a_test database}"
root=$(cd "$(dirname "$0")/.." && pwd)
# The existing harness rejects remote and nonempty databases before writing.
bash "$root/scripts/test-website-builder-native.sh"
bash "$root/scripts/test-website-builder-concurrency.sh"
db="$PHASE3A_TEST_DATABASE_URL"
for file in \
 tests/website-builder/native-phase3f-setup.sql \
 supabase/migrations/20261219235214_website_visual_editor.sql \
 supabase/migrations/20261220010644_website_visual_publishing.sql \
 supabase/migrations/20261220032758_website_visual_public_renderer.sql \
 tests/website-builder/native-phase3f.sql; do
 echo "Phase 3F native: $file"
 psql "$db" -X -v ON_ERROR_STOP=1 -f "$root/$file"
done
