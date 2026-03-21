"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { X, Plus } from "lucide-react"

type CreateTopicDialogProps = {
  open: boolean
  onClose: () => void
  onCreate: (name: string, partitions: number, replicationFactor: number) => Promise<void>
}

export function CreateTopicDialog({ open, onClose, onCreate }: CreateTopicDialogProps) {
  const [name, setName] = useState("")
  const [partitions, setPartitions] = useState("1")
  const [replication, setReplication] = useState("1")
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!open) return null

  const handleCreate = async () => {
    setCreating(true)
    setError(null)
    try {
      await onCreate(name, parseInt(partitions) || 1, parseInt(replication) || 1)
      setName("")
      setPartitions("1")
      setReplication("1")
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to create topic")
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-xl border bg-card shadow-lg">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <h3 className="text-sm font-semibold text-foreground">Create Topic</h3>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="p-5 space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs">Topic Name</Label>
            <Input
              className="font-mono text-xs h-8"
              placeholder="my-topic"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Partitions</Label>
              <Input
                type="number"
                className="text-xs h-8"
                min="1"
                value={partitions}
                onChange={(e) => setPartitions(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Replication Factor</Label>
              <Input
                type="number"
                className="text-xs h-8"
                min="1"
                value={replication}
                onChange={(e) => setReplication(e.target.value)}
              />
            </div>
          </div>
          {error && <p className="text-xs text-destructive">{error}</p>}
        </div>
        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t">
          <Button variant="ghost" size="sm" className="text-xs" onClick={onClose}>Cancel</Button>
          <Button
            size="sm"
            className="text-xs gap-1.5"
            disabled={!name.trim() || creating}
            onClick={handleCreate}
          >
            <Plus className="h-3.5 w-3.5" />
            {creating ? "Creating..." : "Create"}
          </Button>
        </div>
      </div>
    </div>
  )
}
