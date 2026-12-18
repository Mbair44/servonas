"""Configure only the generated disposable Supabase project for browser CI."""
import re
from pathlib import Path

config = Path("supabase/config.jsonc")
if not config.exists():
    config = Path("supabase/config.toml")
text = config.read_text()
text, sites = re.subn(
    r'(?m)^(\s*"?site_url"?\s*[:=]\s*)"[^"]*"',
    r'\g<1>"http://localhost:3000"', text,
)
text, redirects = re.subn(
    r'(?m)^(\s*"?additional_redirect_urls"?\s*[:=]\s*)\[[^\]]*\]',
    r'\g<1>["http://localhost:3000/**"]', text,
)
if sites != 1 or redirects != 1:
    raise SystemExit("Disposable auth origin configuration not found uniquely")
config.write_text(text)
