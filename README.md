# 📮 Deadletter v0.2

Deadletter is a minimal SMTP sink `for now`.

It listens on a local SMTP port, accepts any email, and logs when a message is received.  
Nothing is forwarded. Nothing is delivered.

This is an early version focused only on receiving emails.

---

## Running

```bash
go run ./cmd/deadletter
```
