// Command deadletterctl is a small CLI that talks to a running deadletter
// server over its HTTP API: list, show, replay and export captured emails.
// The API base URL comes from --api or the DEADLETTER_API environment variable.
package main

import (
	"bytes"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
)

var apiBase = flag.String("api", defaultAPI(), "deadletter API base URL")

func defaultAPI() string {
	if v := os.Getenv("DEADLETTER_API"); v != "" {
		return v
	}
	return "http://localhost:8025"
}

type emailRecord struct {
	Immutable struct {
		ID         string `json:"id"`
		ReceivedAt string `json:"received_at"`
		Envelope   struct {
			From string   `json:"from"`
			To   []string `json:"to"`
		} `json:"envelope"`
		Headers map[string]string `json:"headers"`
	} `json:"immutable"`
	Derived struct {
		Repeated bool `json:"repeated"`
	} `json:"derived"`
}

type listResponse struct {
	Items []emailRecord `json:"items"`
}

type emailResponse struct {
	Item emailRecord `json:"item"`
}

type replayRequest struct {
	ID string `json:"id"`
}

type replayResponse struct {
	Result struct {
		Message     string `json:"message"`
		Destination string `json:"destination"`
	} `json:"result"`
}

func main() {
	flag.Parse()
	args := flag.Args()
	if len(args) == 0 {
		usage()
		os.Exit(1)
	}

	switch args[0] {
	case "list":
		if err := listEmails(); err != nil {
			fatal(err)
		}
	case "show":
		if len(args) < 2 {
			fatal(fmt.Errorf("usage: deadletterctl show <id>"))
		}
		if err := showEmail(args[1]); err != nil {
			fatal(err)
		}
	case "replay":
		if len(args) < 2 {
			fatal(fmt.Errorf("usage: deadletterctl replay <id>"))
		}
		if err := replayEmail(args[1]); err != nil {
			fatal(err)
		}
	case "export":
		if len(args) < 3 {
			fatal(fmt.Errorf("usage: deadletterctl export <id> <eml|json>"))
		}
		if err := exportEmail(args[1], args[2]); err != nil {
			fatal(err)
		}
	default:
		usage()
		os.Exit(1)
	}
}

func listEmails() error {
	reqURL := fmt.Sprintf("%s/emails", *apiBase)
	resp, err := http.Get(reqURL)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("list: %s", resp.Status)
	}
	var data listResponse
	if err := json.NewDecoder(resp.Body).Decode(&data); err != nil {
		return err
	}
	for _, item := range data.Items {
		repeated := ""
		if item.Derived.Repeated {
			repeated = " (repeated)"
		}
		fmt.Printf("%s\t%s\t%s\t%s%s\n", item.Immutable.ID, item.Immutable.ReceivedAt, item.Immutable.Envelope.From, item.Immutable.Headers["subject"], repeated)
	}
	return nil
}

func showEmail(id string) error {
	reqURL := fmt.Sprintf("%s/emails/%s", *apiBase, id)
	resp, err := http.Get(reqURL)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(resp.Body)
		return fmt.Errorf("show: %s %s", resp.Status, string(body))
	}
	var data emailResponse
	if err := json.NewDecoder(resp.Body).Decode(&data); err != nil {
		return err
	}
	out, _ := json.MarshalIndent(data.Item, "", "  ")
	fmt.Println(string(out))
	return nil
}

func replayEmail(id string) error {
	payload, _ := json.Marshal(replayRequest{ID: id})
	reqURL := fmt.Sprintf("%s/replay", *apiBase)
	resp, err := http.Post(reqURL, "application/json", bytes.NewReader(payload))
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(resp.Body)
		return fmt.Errorf("replay: %s %s", resp.Status, string(body))
	}
	var data replayResponse
	if err := json.NewDecoder(resp.Body).Decode(&data); err != nil {
		return err
	}
	fmt.Printf("Replayed to %s (%s)\n", data.Result.Destination, data.Result.Message)
	return nil
}

func exportEmail(id, format string) error {
	switch format {
	case "eml":
		resp, err := http.Get(fmt.Sprintf("%s/emails/%s/raw", *apiBase, id))
		if err != nil {
			return err
		}
		defer resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			return fmt.Errorf("export raw: %s", resp.Status)
		}
		return writeToFile(id+".eml", resp.Body)
	case "json":
		resp, err := http.Get(fmt.Sprintf("%s/emails/%s", *apiBase, id))
		if err != nil {
			return err
		}
		defer resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			return fmt.Errorf("export json: %s", resp.Status)
		}
		var data emailResponse
		if err := json.NewDecoder(resp.Body).Decode(&data); err != nil {
			return err
		}
		bytes, _ := json.MarshalIndent(data.Item, "", "  ")
		return os.WriteFile(filepath.Base(id)+".json", bytes, 0o644)
	default:
		return fmt.Errorf("unknown format %s", format)
	}
}

func writeToFile(name string, r io.Reader) error {
	file, err := os.Create(filepath.Base(name))
	if err != nil {
		return err
	}
	defer file.Close()
	_, err = io.Copy(file, r)
	return err
}

func usage() {
	fmt.Println("deadletterctl <command> [options]")
	fmt.Println("Commands:\n  list\n  show <id>\n  replay <id>\n  export <id> <eml|json>")
}

func fatal(err error) {
	fmt.Fprintln(os.Stderr, err)
	os.Exit(1)
}
