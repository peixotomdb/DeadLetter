package storage

import (
	"fmt"
	"strings"
	"testing"
	"time"
)

// mkEmail builds an in-memory email for index tests without touching disk.
func mkEmail(id, from, subject string, receivedAt time.Time, size int) *Email {
	return &Email{
		Immutable: ImmutableMetadata{
			ID:         id,
			ReceivedAt: receivedAt,
			SizeBytes:  size,
			Envelope:   EnvelopeMetadata{From: from, To: []string{"to@example.test"}},
			Headers:    map[string]string{"subject": subject},
		},
	}
}

func TestBuildIndexRebuildsFromDisk(t *testing.T) {
	saver := &Saver{Root: t.TempDir()}
	saved := saveN(t, saver, 3)

	// Simulate a restart: list from disk and build a fresh index.
	fromDisk, err := saver.List()
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	idx := BuildIndex(fromDisk)

	listed := idx.List()
	if len(listed) != 3 {
		t.Fatalf("index has %d emails, want 3", len(listed))
	}
	for i := 0; i < 3; i++ {
		want := saved[2-i].Immutable.ID
		if listed[i].Immutable.ID != want {
			t.Errorf("listed[%d] = %s, want %s (newest first)", i, listed[i].Immutable.ID, want)
		}
	}

	for _, email := range saved {
		got, ok := idx.Get(email.Immutable.ID)
		if !ok || got.Immutable.ID != email.Immutable.ID {
			t.Errorf("Get(%s) = %v, %v", email.Immutable.ID, got, ok)
		}
	}
	if _, ok := idx.Get("missing"); ok {
		t.Errorf("Get(missing) should report not found")
	}

	metrics := idx.MetricsSnapshot()
	if metrics.TotalEmails != 3 {
		t.Errorf("TotalEmails = %d", metrics.TotalEmails)
	}
	wantBytes := 0
	for _, e := range saved {
		wantBytes += e.Immutable.SizeBytes
	}
	if metrics.TotalBytes != wantBytes {
		t.Errorf("TotalBytes = %d, want %d", metrics.TotalBytes, wantBytes)
	}
	if len(metrics.LastIDs) != 3 || metrics.LastIDs[0] != saved[2].Immutable.ID {
		t.Errorf("LastIDs = %v", metrics.LastIDs)
	}
}

func TestBuildIndexSortsUnorderedInput(t *testing.T) {
	now := time.Now()
	oldest := mkEmail("old", "a@b.test", "s1", now.Add(-3*time.Hour), 1)
	middle := mkEmail("mid", "a@b.test", "s2", now.Add(-2*time.Hour), 1)
	newest := mkEmail("new", "a@b.test", "s3", now.Add(-1*time.Hour), 1)

	idx := BuildIndex([]*Email{middle, oldest, newest})
	listed := idx.List()
	gotIDs := []string{listed[0].Immutable.ID, listed[1].Immutable.ID, listed[2].Immutable.ID}
	if strings.Join(gotIDs, ",") != "new,mid,old" {
		t.Errorf("order = %v, want new,mid,old", gotIDs)
	}
}

func TestIndexAddPrependsAndUpdatesMetrics(t *testing.T) {
	idx := BuildIndex(nil)
	now := time.Now()

	idx.Add(mkEmail("first", "a@b.test", "one", now.Add(-time.Second), 10))
	idx.Add(mkEmail("second", "a@b.test", "two", now, 20))

	listed := idx.List()
	if len(listed) != 2 || listed[0].Immutable.ID != "second" {
		t.Fatalf("list = %v", listed)
	}
	m := idx.MetricsSnapshot()
	if m.TotalEmails != 2 || m.TotalBytes != 30 {
		t.Errorf("metrics = %+v", m)
	}
	if len(m.LastIDs) != 2 || m.LastIDs[0] != "second" {
		t.Errorf("LastIDs = %v", m.LastIDs)
	}

	// Empty records are ignored so a crashed save never shows up.
	idx.Add(&Email{})
	idx.Add(nil)
	if got := idx.MetricsSnapshot().TotalEmails; got != 2 {
		t.Errorf("empty email was added, total = %d", got)
	}
}

func TestIndexLastIDsCappedAtTwenty(t *testing.T) {
	idx := BuildIndex(nil)
	now := time.Now()
	for i := 0; i < 25; i++ {
		idx.Add(mkEmail(fmt.Sprintf("id-%02d", i), "a@b.test", fmt.Sprintf("s%d", i), now.Add(time.Duration(i)*time.Millisecond), 1))
	}
	m := idx.MetricsSnapshot()
	if len(m.LastIDs) != 20 {
		t.Errorf("LastIDs len = %d, want 20", len(m.LastIDs))
	}
	if m.LastIDs[0] != "id-24" {
		t.Errorf("LastIDs[0] = %s, want id-24", m.LastIDs[0])
	}
	if m.TotalEmails != 25 {
		t.Errorf("TotalEmails = %d", m.TotalEmails)
	}
}

func TestIndexRemove(t *testing.T) {
	now := time.Now()
	idx := BuildIndex([]*Email{
		mkEmail("a", "x@y.test", "s", now.Add(-2*time.Second), 5),
		mkEmail("b", "x@y.test", "t", now.Add(-1*time.Second), 7),
		mkEmail("c", "x@y.test", "u", now, 9),
	})

	idx.Remove([]string{"b", "", "does-not-exist"})

	if _, ok := idx.Get("b"); ok {
		t.Errorf("b should be gone")
	}
	listed := idx.List()
	if len(listed) != 2 || listed[0].Immutable.ID != "c" || listed[1].Immutable.ID != "a" {
		t.Errorf("list after remove = %v", listed)
	}
	m := idx.MetricsSnapshot()
	if m.TotalEmails != 2 || m.TotalBytes != 14 {
		t.Errorf("metrics after remove = %+v", m)
	}
	if strings.Join(m.LastIDs, ",") != "c,a" {
		t.Errorf("LastIDs after remove = %v", m.LastIDs)
	}

	// No-ops must not panic.
	idx.Remove(nil)
	var nilIdx *Index
	nilIdx.Remove([]string{"a"})
}

func TestIndexFlagsRepeatedSenderAndSubjectWithinWindow(t *testing.T) {
	now := time.Now()
	idx := BuildIndex(nil)

	idx.Add(mkEmail("dup-1", "Alerts <alerts@example.test>", "Disk full", now.Add(-10*time.Second), 1))
	idx.Add(mkEmail("other", "alerts@example.test", "Something else", now.Add(-5*time.Second), 1))
	idx.Add(mkEmail("dup-2", "alerts <ALERTS@example.test>", "disk full", now, 1))

	flagged := 0
	for _, id := range []string{"dup-1", "dup-2"} {
		if idx.DerivedInfoFor(id).Repeated {
			flagged++
		}
	}
	if flagged == 0 {
		t.Errorf("expected at least one of the duplicate pair to be flagged as repeated")
	}
	if idx.DerivedInfoFor("other").Repeated {
		t.Errorf("email with a different subject must not be flagged")
	}
	if idx.DerivedInfoFor("unknown").Repeated {
		t.Errorf("unknown id must report a zero DerivedInfo")
	}
}

func TestIndexDoesNotFlagRepeatsOutsideWindow(t *testing.T) {
	now := time.Now()
	// The window is measured from now: only messages received within the last
	// minute count as live repeats, so two old twins are never flagged.
	idx := BuildIndex([]*Email{
		mkEmail("old", "a@b.test", "same", now.Add(-10*time.Minute), 1),
		mkEmail("less-old", "a@b.test", "same", now.Add(-5*time.Minute), 1),
	})
	if idx.DerivedInfoFor("old").Repeated || idx.DerivedInfoFor("less-old").Repeated {
		t.Errorf("emails outside the one minute window must not be flagged as repeated")
	}
}

func TestRepetitionSignatureNormalises(t *testing.T) {
	a := repetitionSignature(mkEmail("1", "  A@B.test ", " Hello ", time.Now(), 1))
	b := repetitionSignature(mkEmail("2", "a@b.test", "hello", time.Now(), 1))
	if a != b {
		t.Errorf("signatures differ: %q vs %q", a, b)
	}
}

func TestIndexTimelineEvents(t *testing.T) {
	empty := BuildIndex(nil)
	if got := empty.TimelineEvents(); len(got) != 1 || !strings.Contains(got[0], "No emails") {
		t.Errorf("empty timeline = %v", got)
	}

	now := time.Now()
	idx := BuildIndex([]*Email{
		mkEmail("recent-1", "a@b.test", "s", now.Add(-10*time.Second), 1),
		mkEmail("recent-2", "a@b.test", "s", now, 1),
		mkEmail("stale", "a@b.test", "s", now.Add(-time.Hour), 1),
	})
	events := idx.TimelineEvents()
	joined := strings.Join(events, "\n")
	if !strings.Contains(joined, "Last email received just now from a@b.test") {
		t.Errorf("missing last-email line: %v", events)
	}
	if !strings.Contains(joined, "2 emails captured in the last 5 minutes") {
		t.Errorf("missing recent count: %v", events)
	}
	if !strings.Contains(joined, "flagged as repeated") {
		t.Errorf("missing repeated summary: %v", events)
	}
}

func TestFormatDurationSince(t *testing.T) {
	cases := []struct {
		ago  time.Duration
		want string
	}{
		{10 * time.Second, "just now"},
		{5 * time.Minute, "5 minutes ago"},
		{3 * time.Hour, "3 hours ago"},
	}
	for _, tc := range cases {
		if got := formatDurationSince(time.Now().Add(-tc.ago)); got != tc.want {
			t.Errorf("formatDurationSince(%v) = %q, want %q", tc.ago, got, tc.want)
		}
	}
}
