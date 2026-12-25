# Traffic generators

Python helpers for smoke tests and demos against a local deadletter. Synthetic data only.

- `send_email.py`: one HTML email to the SMTP sink (port 1025)
- `send_email_ST.py`: stress test with parallel workers at a chosen rate
- `send_kafka.py`: Kafka producer with AVRO samples (`--broker localhost:9092`)
- `mailer-python/`: templated campaign mailer with a fake recipient list

```bash
python3 examples/send_email.py
python3 examples/send_email_ST.py --host 127.0.0.1 --port 1025 --rate 50
```
