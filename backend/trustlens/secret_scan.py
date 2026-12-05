"""Keep credentials out of snapshots, the database and LLM requests.

Path rules skip credential stores and secret-named files before they are read;
content rules skip files that still look like they hold a key or token. Matches
are reported by kind only: the matched text is never stored, logged or echoed.
"""
import re

SECRET_DIRS = {
    ".aws", ".ssh", ".gnupg", ".gpg", ".claude", ".cursor", ".codex", ".gemini", ".docker", ".kube", ".config",
    ".azure", ".gcloud", ".terraform", ".vagrant", ".heroku", ".netlify", ".vercel", ".firebase", ".vscode", ".idea",
    ".password-store", ".cache", ".local", ".npm", ".yarn", ".pnpm-store", ".m2", ".gradle", ".cargo", ".pki", ".secrets",
}

SECRET_NAME = re.compile(
    r"(?:secret|credential|private[_-]?key|service[_-]?account|serviceaccountkey|"
    r"(?:^|/)\.?(?:npmrc|pypirc|netrc|pgpass|htpasswd|git-credentials|dockercfg)(?:$|\.)|"
    r"(?:^|/)id_(?:rsa|dsa|ecdsa|ed25519)(?:$|\.)|\.(?:pem|key|p12|pfx|jks|keystore|ppk|asc|gpg|kdbx)$|"
    r"(?:^|/)google-services\.json$|(?:^|/)googleservice-info\.plist$|(?:^|/)appsettings\.[^/]*\.json$|\.tfvars(?:\.json)?$|\.tfstate|"
    r"kubeconfig|(?:^|/)(?:access|api|auth|refresh|bearer)[_-]?(?:token|key)s?\.(?:json|ya?ml|toml|txt)$|(?:^|/)passwords?\.(?:json|ya?ml|toml|txt)$|"
    r"(?:^|/)tokens?\.(?:json|ya?ml|toml|txt)$|(?:^|/)auth\.json$)",
    re.IGNORECASE,
)

SECRET_CONTENT: list[tuple[str, re.Pattern]] = [
    ("private key", re.compile(r"-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----")),
    ("AWS access key", re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b")),
    ("GitHub token", re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b")),
    ("API secret key", re.compile(r"\bsk-(?:ant-|proj-|live-)?[A-Za-z0-9_-]{32,}")),
    ("Slack token", re.compile(r"\bxox[abprs]-[A-Za-z0-9-]{10,}")),
    ("Google API key", re.compile(r"\bAIza[0-9A-Za-z_-]{35}\b")),
    ("Stripe live key", re.compile(r"\b[rs]k_live_[0-9A-Za-z]{20,}\b")),
    ("npm token", re.compile(r"\bnpm_[A-Za-z0-9]{36}\b")),
    ("service account key", re.compile(r"\"type\"\s*:\s*\"service_account\"")),
    ("registry auth", re.compile(r"\"auth\"\s*:\s*\"[A-Za-z0-9+/]{16,}={0,2}\"")),
]

# Trojan Source: bidirectional overrides/isolates and invisible formatting marks.
BIDI_CONTROLS = re.compile("[‪-‮⁦-⁩‎‏؜]")


def secret_path(path: str) -> bool:
    parts = path.split("/")
    return any(part.lower() in SECRET_DIRS for part in parts[:-1]) or bool(SECRET_NAME.search(path))


def secret_kind(content: str) -> str | None:
    for kind, pattern in SECRET_CONTENT:
        if pattern.search(content):
            return kind
    return None
