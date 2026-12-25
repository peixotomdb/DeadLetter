#!/usr/bin/env python3
import argparse
import smtplib
import threading
import time
import random
import string
import datetime
from email.message import EmailMessage


def rand(n=8):
    return "".join(random.choices(string.ascii_lowercase, k=n))


def build_message():
    msg = EmailMessage()
    msg["From"] = f"{rand()}@deadletter.dev"
    msg["To"] = f"{rand()}@local.smtp"
    msg["Subject"] = f"stress-{rand(6)}"
    msg["Date"] = datetime.datetime.now(
        datetime.timezone.utc
    ).strftime("%a, %d %b %Y %H:%M:%S %z")
    msg.set_content("stress test\n" * 5)
    return msg


def worker(worker_id, host, port, rate, stop_event, stats):
    sent = 0
    delay = 1.0 / rate if rate > 0 else 0

    try:
        with smtplib.SMTP(host, port, timeout=5) as smtp:
            while not stop_event.is_set():
                msg = build_message()
                smtp.send_message(msg)
                sent += 1
                if delay:
                    time.sleep(delay)
    except Exception as e:
        print(f"[worker {worker_id}] error: {e}")

    stats[worker_id] = sent


def main():
    parser = argparse.ArgumentParser(description="SMTP stress test sender")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=1025)
    parser.add_argument("--workers", type=int, default=50)
    parser.add_argument("--rate", type=float, default=10.0,
                        help="emails per second per worker")
    parser.add_argument("--duration", type=int, default=30,
                        help="duration in seconds")
    args = parser.parse_args()

    stop_event = threading.Event()
    stats = {}

    threads = []
    print(
        f"Starting stress test: "
        f"{args.workers} workers, "
        f"{args.rate} emails/sec/worker, "
        f"{args.duration}s"
    )

    for i in range(args.workers):
        t = threading.Thread(
            target=worker,
            args=(i, args.host, args.port, args.rate, stop_event, stats),
            daemon=True,
        )
        threads.append(t)
        t.start()

    time.sleep(args.duration)
    stop_event.set()

    for t in threads:
        t.join()

    total = sum(stats.values())
    print(f"\nDone.")
    print(f"Total emails sent: {total}")
    print(f"Approx rate: {total / args.duration:.1f} emails/sec")


if __name__ == "__main__":
    main()