package main

import (
	"flag"
	"log"

	"github.com/peixotomdb/deadletter/internal/smtp"
	"github.com/peixotomdb/deadletter/internal/storage"
)

func main() {
	addr := flag.String("addr", ":1025", "TCP address to listen on")
	dataDir := flag.String("data-dir", "data", "directory to store captured emails")
	flag.Parse()

	saver := &storage.Saver{Root: *dataDir}
	server := smtp.NewServer(*addr, log.Default(), saver)

	log.Printf("deadletter (v0.2) data dir: %s", saver.Root)

	if err := server.ListenAndServe(); err != nil {
		log.Fatalf("smtp server: %v", err)
	}
}
