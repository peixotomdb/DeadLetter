#!/usr/bin/env python3
import argparse
import datetime
import random
import smtplib
import string
from email.message import EmailMessage


def random_string(length: int = 8) -> str:
    return "".join(random.choices(string.ascii_lowercase, k=length))


def random_email() -> str:
    domains = ["example.com", "mail.test", "deadletter.dev", "local.smtp"]
    return f"{random_string(6)}@{random.choice(domains)}"


def random_subject() -> str:
    subjects = [
        "Test message",
        "Random notification",
        "Hello there 👋",
        "Deadletter ping",
        "Automated email",
    ]
    return random.choice(subjects)


def random_content() -> str:
    sentences = [
        "Este é um email completamente aleatório ✨.",
        "Gerado automaticamente para testes de SMTP.",
        "Nada para ver aqui, segue viagem.",
        "Se estás a ler isto, o SMTP funcionou ✅.",
        "Python a mandar emails como um campeão 🐍.",
    ]
    body = "\n".join(random.sample(sentences, k=3))
    return f"Olá!\n\n{body}\n\nAbraço,\nDeadletter Bot\n"


def build_message(sender: str, recipient: str) -> EmailMessage:
    msg = EmailMessage()
    msg["From"] = sender
    msg["To"] = recipient
    msg["Subject"] = random_subject()
    msg["Date"] = datetime.datetime.now(datetime.timezone.utc).strftime(
        "%a, %d %b %Y %H:%M:%S %z"
    )
    msg.set_content(random_content())
    return msg


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Send a random email to the local deadletter SMTP server."
    )
    parser.add_argument("--host", default="127.0.0.1", help="SMTP host (default: %(default)s)")
    parser.add_argument("--port", type=int, default=1025, help="SMTP port (default: %(default)s)")
    parser.add_argument("--from", dest="sender", default=random_email(), help="MAIL FROM address")
    parser.add_argument("--to", dest="recipient", default=random_email(), help="RCPT TO address")
    args = parser.parse_args()

    msg = build_message(args.sender, args.recipient)

    with smtplib.SMTP(host=args.host, port=args.port) as smtp:
        smtp.set_debuglevel(1)
        smtp.send_message(msg)


if __name__ == "__main__":
    main()
