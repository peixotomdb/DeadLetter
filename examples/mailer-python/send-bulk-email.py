#!/usr/bin/env python3
import base64
import os
import datetime
import csv
import random
import smtplib
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from email.message import EmailMessage
from pathlib import Path

# ==========================
# CONFIG
# ==========================
SMTP_HOST = os.environ.get("SMTP_HOST", "127.0.0.1")
SMTP_PORT = int(os.environ.get("SMTP_PORT", "1025"))

TOTAL_EMAILS = 128
MAX_WORKERS = 20
EMAILS_PER_WORKER = 10

BASE_DIR = Path(__file__).parent
TEMPLATE_DIR = BASE_DIR / "templates"
LOGO_PATH = BASE_DIR.parent.parent / "deadletter-ui" / "public" / "WhiteBackgroundLogo.jpg"

# ==========================
# EMAIL TYPES (SUBJECT -> TEMPLATE)
# ==========================
EMAIL_TYPES = [
    ("Password reset request", "password_reset.html"),
    ("Verify your email address", "verify_email.html"),
    ("Account notification", "account_notification.html"),
    ("Build completed successfully", "build_success.html"),
    ("Test environment alert", "test_alert.html"),
    ("Weekly test report", "weekly_report.html"),
    ("Security notice", "security_notice.html"),
]

# ==========================
# REALISTIC SENDERS
# ==========================
SENDER_NAMES = [
    "System Notifications",
    "Account Service",
    "Auth Service",
    "Backend Worker",
    "QA Environment",
]

LOCAL_PARTS = ["noreply", "support", "notifications", "system", "alerts"]
DOMAINS = ["company.test", "example.test", "local.test"]

ENVIRONMENTS = ["LOCAL", "DEV", "QA"]
STATUSES = ["OK", "WARN", "FAIL"]

def load_logo_data() -> str:
    """Embed the shared UI logo as a data URI for all emails."""
    try:
        raw = LOGO_PATH.read_bytes()
    except FileNotFoundError as exc:
        raise FileNotFoundError(f"Logo asset not found: {LOGO_PATH}") from exc
    data = base64.b64encode(raw).decode("ascii")
    return f"data:image/jpeg;base64,{data}"

LOGO_DATA_URI = load_logo_data()

# ==========================
def random_sender() -> str:
    return (
        f"{random.choice(SENDER_NAMES)} "
        f"<{random.choice(LOCAL_PARTS)}+{random.randint(1000,999999)}"
        f"@{random.choice(DOMAINS)}>"
    )

def load_recipients() -> list[str]:
    with open(BASE_DIR / "recipients.csv", encoding="utf-8") as f:
        return [row[0] for row in csv.reader(f) if row]

def load_template(name: str) -> str:
    return (TEMPLATE_DIR / name).read_text(encoding="utf-8")

def render_template(template_name: str, recipient: str) -> str:
    html = load_template(template_name)
    now = datetime.datetime.utcnow()

    data = {
        "email": recipient,
        "timestamp": now.strftime("%Y-%m-%d %H:%M:%S UTC"),
        "id": str(random.randint(100000, 999999)),
        "environment": random.choice(ENVIRONMENTS),
        "status": random.choice(STATUSES),
        "logo": LOGO_DATA_URI,
    }

    for k, v in data.items():
        html = html.replace(f"{{{{{k}}}}}", v)

    return html

def build_message(recipient: str) -> EmailMessage:
    subject, template = random.choice(EMAIL_TYPES)
    html = render_template(template, recipient)

    msg = EmailMessage()
    msg["From"] = random_sender()
    msg["To"] = recipient
    msg["Subject"] = f"[TEST] {subject}"

    msg.set_content("This is an automated test email.")
    msg.add_alternative(html, subtype="html")

    return msg

def smtp_worker(recipients: list[str]) -> int:
    sent = 0
    with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=10) as server:
        for r in recipients:
            server.send_message(build_message(r))
            sent += 1
    return sent

# ==========================
def main():
    recipients = load_recipients()

    # força TOTAL_EMAILS
    recipients = (recipients * ((TOTAL_EMAILS // len(recipients)) + 1))[:TOTAL_EMAILS]

    chunks = [
        recipients[i:i + EMAILS_PER_WORKER]
        for i in range(0, len(recipients), EMAILS_PER_WORKER)
    ]

    print(f"🚀 Sending {TOTAL_EMAILS} beautifully-rendered test emails")
    print(f"🧵 Workers: {MAX_WORKERS}")
    print(f"📦 Chunks: {len(chunks)}")

    start = time.perf_counter()
    total_sent = 0

    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as executor:
        futures = [executor.submit(smtp_worker, c) for c in chunks]
        for f in as_completed(futures):
            total_sent += f.result()

    elapsed = time.perf_counter() - start
    print("\n📊 STATS")
    print(f"✅ Sent: {total_sent}")
    print(f"⏱ Time: {elapsed:.2f}s")
    print(f"⚡ Throughput: {total_sent / elapsed:.1f} emails/sec")

if __name__ == "__main__":
    main()
