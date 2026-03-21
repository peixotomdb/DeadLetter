#!/usr/bin/env python3
"""
Kafka test message producer for deadLetter.
Produces sample messages across multiple topics to exercise the Kafka UI.

Usage:
    pip install kafka-python-ng
    python send_kafka.py
    python send_kafka.py --broker localhost:9092 --topics 5 --messages 50
"""
import argparse
import json
import random
import string
import time
import uuid
from datetime import datetime, timezone

from kafka import KafkaProducer, KafkaAdminClient
from kafka.admin import NewTopic
from kafka.errors import TopicAlreadyExistsError


# ── Sample data ──────────────────────────────────────────

SERVICES = ["user-service", "order-service", "payment-service", "notification-service", "inventory-service"]
ACTIONS = ["created", "updated", "deleted", "processed", "failed", "retried", "completed"]
STATUSES = ["success", "error", "pending", "timeout", "cancelled"]
USERS = ["alice", "bob", "carlos", "diana", "eve", "frank", "grace", "hugo"]
PRODUCTS = ["Widget Pro", "Gadget X", "Thingamajig 3000", "Doohickey Plus", "Gizmo Ultra"]
CURRENCIES = ["EUR", "USD", "GBP", "BRL"]
ENVIRONMENTS = ["production", "staging", "development"]

TOPIC_TEMPLATES = [
    "orders",
    "payments",
    "user-events",
    "notifications",
    "inventory-updates",
    "audit-log",
    "error-events",
    "analytics-clicks",
    "shipping-updates",
    "webhook-inbound",
]


def random_string(n: int = 8) -> str:
    return "".join(random.choices(string.ascii_lowercase + string.digits, k=n))


def generate_order_event() -> dict:
    return {
        "order_id": str(uuid.uuid4()),
        "customer": random.choice(USERS),
        "items": [
            {"product": random.choice(PRODUCTS), "qty": random.randint(1, 5), "price": round(random.uniform(9.99, 299.99), 2)}
            for _ in range(random.randint(1, 4))
        ],
        "total": round(random.uniform(10, 1200), 2),
        "currency": random.choice(CURRENCIES),
        "status": random.choice(STATUSES),
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


def generate_payment_event() -> dict:
    return {
        "payment_id": str(uuid.uuid4()),
        "order_id": str(uuid.uuid4()),
        "amount": round(random.uniform(5, 999), 2),
        "currency": random.choice(CURRENCIES),
        "method": random.choice(["credit_card", "paypal", "bank_transfer", "pix", "mbway"]),
        "status": random.choice(["authorized", "captured", "declined", "refunded"]),
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


def generate_user_event() -> dict:
    user = random.choice(USERS)
    action = random.choice(["login", "logout", "signup", "password_reset", "profile_update", "2fa_enabled"])
    return {
        "user_id": str(uuid.uuid4()),
        "username": user,
        "action": action,
        "ip": f"{random.randint(10,192)}.{random.randint(0,255)}.{random.randint(0,255)}.{random.randint(1,254)}",
        "user_agent": random.choice(["Mozilla/5.0", "Chrome/120", "Safari/17", "curl/8.4"]),
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


def generate_notification_event() -> dict:
    return {
        "notification_id": str(uuid.uuid4()),
        "type": random.choice(["email", "sms", "push", "webhook"]),
        "recipient": f"{random.choice(USERS)}@deadletter.dev",
        "subject": random.choice(["Order confirmed", "Payment received", "Shipping update", "Account alert", "Welcome!"]),
        "status": random.choice(["sent", "delivered", "bounced", "failed"]),
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


def generate_error_event() -> dict:
    return {
        "error_id": str(uuid.uuid4()),
        "service": random.choice(SERVICES),
        "level": random.choice(["ERROR", "FATAL", "WARN"]),
        "message": random.choice([
            "Connection timeout to database",
            "Failed to process message: invalid payload",
            "Rate limit exceeded for API endpoint",
            "Null pointer exception in handler",
            "Circuit breaker open for downstream service",
            "Deserialization error: unknown schema",
        ]),
        "stack_trace": f"at {random.choice(SERVICES)}.handler(line:{random.randint(10,500)})",
        "environment": random.choice(ENVIRONMENTS),
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


def generate_generic_event() -> dict:
    return {
        "event_id": str(uuid.uuid4()),
        "source": random.choice(SERVICES),
        "action": random.choice(ACTIONS),
        "entity_type": random.choice(["order", "user", "product", "payment", "session"]),
        "entity_id": str(uuid.uuid4()),
        "metadata": {
            "environment": random.choice(ENVIRONMENTS),
            "version": f"v{random.randint(1,3)}.{random.randint(0,9)}.{random.randint(0,20)}",
            "correlation_id": str(uuid.uuid4()),
        },
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


GENERATORS = {
    "orders": generate_order_event,
    "payments": generate_payment_event,
    "user-events": generate_user_event,
    "notifications": generate_notification_event,
    "error-events": generate_error_event,
}


def create_topics(admin: KafkaAdminClient, topic_names: list[str], partitions: int = 3):
    new_topics = [NewTopic(name=t, num_partitions=partitions, replication_factor=1) for t in topic_names]
    for topic in new_topics:
        try:
            admin.create_topics([topic])
            print(f"  + Created topic: {topic.name}")
        except TopicAlreadyExistsError:
            print(f"  ~ Topic exists:  {topic.name}")


def produce_messages(producer: KafkaProducer, topic_names: list[str], count: int, delay: float):
    for i in range(count):
        topic = random.choice(topic_names)
        generator = GENERATORS.get(topic, generate_generic_event)
        payload = generator()

        key = payload.get("order_id") or payload.get("user_id") or payload.get("event_id") or str(uuid.uuid4())

        headers = [
            ("source", random.choice(SERVICES).encode()),
            ("content-type", b"application/json"),
            ("correlation-id", str(uuid.uuid4()).encode()),
        ]

        producer.send(
            topic,
            key=key.encode(),
            value=json.dumps(payload, ensure_ascii=False).encode(),
            headers=headers,
        )

        if (i + 1) % 10 == 0 or i == count - 1:
            print(f"  [{i+1}/{count}] → {topic}: {key[:16]}...")

        if delay > 0:
            time.sleep(delay)

    producer.flush()


def main():
    parser = argparse.ArgumentParser(description="Kafka test producer for deadLetter")
    parser.add_argument("--broker", default="localhost:9092", help="Kafka broker address")
    parser.add_argument("--topics", type=int, default=5, help="Number of topics to create (max 10)")
    parser.add_argument("--messages", type=int, default=50, help="Total messages to produce")
    parser.add_argument("--partitions", type=int, default=3, help="Partitions per topic")
    parser.add_argument("--delay", type=float, default=0.05, help="Delay between messages (seconds)")
    args = parser.parse_args()

    topic_count = min(args.topics, len(TOPIC_TEMPLATES))
    topic_names = TOPIC_TEMPLATES[:topic_count]

    print(f"\n📮 deadLetter Kafka test producer")
    print(f"   Broker:   {args.broker}")
    print(f"   Topics:   {topic_count}")
    print(f"   Messages: {args.messages}\n")

    print("Creating topics...")
    admin = KafkaAdminClient(bootstrap_servers=args.broker)
    create_topics(admin, topic_names, args.partitions)
    admin.close()

    print("\nProducing messages...")
    producer = KafkaProducer(
        bootstrap_servers=args.broker,
        acks="all",
        retries=3,
    )
    produce_messages(producer, topic_names, args.messages, args.delay)
    producer.close()

    print(f"\n✅ Done! Produced {args.messages} messages across {topic_count} topics.\n")


if __name__ == "__main__":
    main()
