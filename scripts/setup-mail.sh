#!/usr/bin/env bash
# Creates ~/.van-gogh/mail.conf for macOS and Linux.
#
#   scripts/setup-mail.sh                          # prompts; password hidden
#   scripts/setup-mail.sh you@gmail.com abcd...    # non-interactive
#   VANGOGH_SMTP_USER=... VANGOGH_SMTP_PASSWORD=... scripts/setup-mail.sh
#
# The app password is created at https://myaccount.google.com/apppasswords
# (the Google account needs 2-Step Verification; check the avatar there is the
# account you mean). Re-running replaces the file. It lives outside the repo
# with 0600 permissions, so the password never enters a commit.
set -euo pipefail

conf_dir="${HOME}/.van-gogh"
conf="${conf_dir}/mail.conf"

user="${1:-${VANGOGH_SMTP_USER:-}}"
password="${2:-${VANGOGH_SMTP_PASSWORD:-}}"

echo "Create or revoke app passwords at https://myaccount.google.com/apppasswords"
echo

if [ -z "${user}" ]; then
    printf 'Gmail address: '
    IFS= read -r user || true
fi

if [ -z "${password}" ]; then
    if [ -t 0 ]; then
        printf 'App password (input hidden): '
        IFS= read -rs password
        printf '\n'
    else
        IFS= read -r password || true     # piped input
    fi
fi

# A pasted app password is shown as "abcd efgh ijkl mnop"; both the display
# form and the compact form authenticate once the spaces are gone.
user="$(printf '%s' "${user}" | tr -d '[:space:]')"
password="$(printf '%s' "${password}" | tr -d '[:space:]')"

if [ -z "${user}" ] || [ -z "${password}" ]; then
    echo "Need both the address and the app password — nothing written." >&2
    exit 1
fi

case "${user}" in
    *@*) ;;
    *)
        echo "That does not look like an email address: ${user}" >&2
        exit 1
        ;;
esac

umask 077
mkdir -p "${conf_dir}"

cat > "${conf}" <<EOF
# VanGogh mail settings — created $(date +%Y-%m-%d).
# SMTP only: this file is the sole source of truth (no environment variables).
# App passwords: https://myaccount.google.com/apppasswords
smtpHost = smtp.gmail.com
smtpPort = 587
smtpTls = starttls
smtpUser = ${user}
smtpPassword = ${password}
from = ${user}
EOF

chmod 600 "${conf}"

echo "Wrote ${conf}"
echo

if command -v node >/dev/null 2>&1; then
    echo "Checking the login (no mail is sent)..."
    if node "$(dirname "$0")/check-smtp.mjs"; then
        echo
        echo "Restart VanGogh, then sign up; the code goes to the address on the form."
    else
        echo
        echo "Google refused the login. Create a fresh app password for ${user}" >&2
        echo "at https://myaccount.google.com/apppasswords and run this again." >&2
        exit 1
    fi
else
    echo "Node is not installed, so the login was not checked."
    echo "Restart VanGogh and sign up; a refused login shows as 'mail send failed: 535 ...'."
fi