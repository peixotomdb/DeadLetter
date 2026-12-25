package events

import (
	"testing"
	"time"
)

func recv(t *testing.T, ch <-chan Event) Event {
	t.Helper()
	select {
	case evt, ok := <-ch:
		if !ok {
			t.Fatalf("channel closed unexpectedly")
		}
		return evt
	case <-time.After(2 * time.Second):
		t.Fatalf("timed out waiting for event")
	}
	return Event{}
}

func TestBusPublishReachesEverySubscriber(t *testing.T) {
	bus := NewBus()
	a, unsubA := bus.Subscribe()
	defer unsubA()
	b, unsubB := bus.Subscribe()
	defer unsubB()

	loc := time.FixedZone("plus-two", 2*3600)
	bus.Publish(Event{Type: "email.received", Timestamp: time.Date(2024, 1, 2, 3, 4, 5, 0, loc), Payload: map[string]interface{}{"id": "x"}})

	for name, ch := range map[string]<-chan Event{"a": a, "b": b} {
		evt := recv(t, ch)
		if evt.Type != "email.received" {
			t.Errorf("%s: type = %q", name, evt.Type)
		}
		if evt.Payload["id"] != "x" {
			t.Errorf("%s: payload = %v", name, evt.Payload)
		}
		if evt.Timestamp.Location() != time.UTC {
			t.Errorf("%s: timestamp should be normalised to UTC, got %v", name, evt.Timestamp.Location())
		}
	}
}

func TestBusUnsubscribeClosesChannelAndStopsDelivery(t *testing.T) {
	bus := NewBus()
	ch, unsubscribe := bus.Subscribe()
	unsubscribe()
	// Calling it twice must be safe.
	unsubscribe()

	if _, ok := <-ch; ok {
		t.Fatalf("channel should be closed after unsubscribe")
	}

	// Publishing after unsubscribe must not panic on the closed channel.
	bus.Publish(Event{Type: "after"})
}

func TestBusSlowSubscriberDoesNotBlockPublisher(t *testing.T) {
	bus := NewBus()
	ch, unsubscribe := bus.Subscribe()
	defer unsubscribe()

	// The subscriber never reads. Each channel is buffered at 16, so publishing
	// well beyond that must drop events instead of blocking.
	done := make(chan struct{})
	go func() {
		for i := 0; i < 100; i++ {
			bus.Publish(Event{Type: "burst"})
		}
		close(done)
	}()

	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatalf("Publish blocked on a slow subscriber")
	}

	if got := len(ch); got != 16 {
		t.Errorf("buffered events = %d, want 16 (channel capacity)", got)
	}
}

func TestBusCloseIsIdempotentAndStopsPublishing(t *testing.T) {
	bus := NewBus()
	ch, unsubscribe := bus.Subscribe()

	bus.Close()
	bus.Close()

	if _, ok := <-ch; ok {
		t.Fatalf("subscriber channel should be closed after Close")
	}

	// Neither of these may panic or block after Close.
	bus.Publish(Event{Type: "ignored"})
	unsubscribe()

	late, lateUnsub := bus.Subscribe()
	defer lateUnsub()
	if _, ok := <-late; ok {
		t.Fatalf("subscribing after Close must return an already closed channel")
	}
}

func TestBusConcurrentPublishAndSubscribe(t *testing.T) {
	bus := NewBus()
	defer bus.Close()

	stop := make(chan struct{})
	finished := make(chan struct{})
	go func() {
		defer close(finished)
		for {
			select {
			case <-stop:
				return
			default:
				bus.Publish(Event{Type: "tick"})
			}
		}
	}()

	for i := 0; i < 50; i++ {
		ch, unsubscribe := bus.Subscribe()
		recv(t, ch)
		unsubscribe()
	}
	close(stop)
	<-finished
}
