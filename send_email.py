#!/usr/bin/env python3
import argparse
import datetime
import smtplib
from email.message import EmailMessage


def build_message(sender: str, recipient: str) -> EmailMessage:
    msg = EmailMessage()
    msg["From"] = sender
    msg["To"] = recipient
    msg["Subject"] = "deadletter test email"
    msg["Date"] = datetime.datetime.now(datetime.timezone.utc).strftime(
        "%a, %d %b %Y %H:%M:%S %z"
    )
    msg.set_content(
        "Olá!,\n\nEste é um email de teste enviado pelo script sendEmail.\n\nCheers,\nDeadletter\n"
    )
    return msg


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Send a sample email to the local deadletter SMTP server."
    )
    parser.add_argument("--host", default="127.0.0.1", help="SMTP host (default: %(default)s)")
    parser.add_argument("--port", type=int, default=1025, help="SMTP port (default: %(default)s)")
    parser.add_argument("--from", dest="sender", default="sender@example.com", help="MAIL FROM address")
    parser.add_argument("--to", dest="recipient", default="receiver@example.com", help="RCPT TO address")
    args = parser.parse_args()

    msg = build_message(args.sender, args.recipient)

    with smtplib.SMTP(host=args.host, port=args.port) as smtp:
        smtp.set_debuglevel(1)
        smtp.send_message(msg)


if __name__ == "__main__":
    main()
