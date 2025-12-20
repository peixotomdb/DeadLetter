#!/usr/bin/env python3
import smtplib
import csv
import random
import datetime
import time
from email.message import EmailMessage
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

# ==========================
# CONFIG
# ==========================
SMTP_HOST = "127.0.0.1"
SMTP_PORT = 1025

SMTP_USER = None
SMTP_PASS = None

SENDER = "sender@example.com"
SUBJECT = "🚀 HTML Render Stress Test"

MAX_WORKERS = 50
EMAILS_PER_WORKER = 30

# ==========================
# LOADERS
# ==========================
def load_html_template(path: str) -> str:
    return Path(path).read_text(encoding="utf-8")


def load_recipients_csv(path: str) -> list[str]:
    with open(path, newline="", encoding="utf-8") as f:
        return [row[0] for row in csv.reader(f) if row]


# ==========================
# HTML RENDER
# ==========================
def render_html(template: str, recipient: str) -> str:
    now = datetime.datetime.utcnow()

    replacements = {
        "{{email}}": recipient,
        "{{timestamp}}": now.strftime("%Y-%m-%d %H:%M:%S UTC"),
        "{{year}}": str(now.year),
        "{{id}}": str(random.randint(100000, 999999)),
        "{{score}}": str(random.randint(1, 100)),
        "{{status}}": random.choice(["OK", "WARN", "FAIL", "REVIEW"]),
        "{{client}}": random.choice(["Gmail", "Outlook", "Apple Mail"]),
        "{{send_type}}": random.choice(["Bulk", "Test", "Stress"]),
        "{{priority}}": random.choice(["Low", "Normal", "High"]),
    }

    html = template
    for k, v in replacements.items():
        html = html.replace(k, v)

    return html


def build_message(recipient: str, html: str) -> EmailMessage:
    msg = EmailMessage()
    msg["From"] = SENDER
    msg["To"] = recipient
    msg["Subject"] = SUBJECT

    msg.set_content("HTML only")
    msg.add_alternative(html, subtype="html")

    return msg


# ==========================
# WORKER
# ==========================
def smtp_worker(recipients: list[str], html_template: str) -> int:
    sent = 0

    with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=10) as server:
        if SMTP_USER:
            server.starttls()
            server.login(SMTP_USER, SMTP_PASS)

        for recipient in recipients:
            html = render_html(html_template, recipient)
            msg = build_message(recipient, html)
            server.send_message(msg)
            sent += 1

    return sent


# ==========================
# MAIN
# ==========================
def main():
    start = time.perf_counter()

    html_template = load_html_template("hard-template.html")
    recipients = load_recipients_csv("recipients.csv")

    chunks = [
        recipients[i:i + EMAILS_PER_WORKER]
        for i in range(0, len(recipients), EMAILS_PER_WORKER)
    ]

    print(f"🚀 Sending {len(recipients)} emails")
    print(f"🧵 Workers: {MAX_WORKERS}")
    print(f"📦 Chunks: {len(chunks)}")

    total_sent = 0

    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as executor:
        futures = [
            executor.submit(smtp_worker, chunk, html_template)
            for chunk in chunks
        ]

        for future in as_completed(futures):
            total_sent += future.result()

    elapsed = time.perf_counter() - start
    rate = total_sent / elapsed if elapsed > 0 else 0

    print("\n📊 STATS")
    print(f"✅ Sent: {total_sent}")
    print(f"⏱ Time: {elapsed:.3f} seconds")
    print(f"⚡ Throughput: {rate:.1f} emails/sec")


if __name__ == "__main__":
    main()
