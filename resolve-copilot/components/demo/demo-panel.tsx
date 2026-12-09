'use client'

import { FlaskConical, RotateCcw, X } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { DEMO_MODE, demoStore, useDemoConfig, type SimulatedStatus } from '@/lib/demo/demo-store'

const STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: 'none', label: 'None (success)' },
  { value: '400', label: '400 Validation' },
  { value: '401', label: '401 Session expired' },
  { value: '403', label: '403 No permission' },
  { value: '429', label: '429 Throttled' },
  { value: '500', label: '500 Server error' },
  { value: '503', label: '503 Unavailable' },
]

export function DemoPanel() {
  if (!DEMO_MODE) return null
  return <DemoPanelInner />
}

function DemoPanelInner() {
  const config = useDemoConfig()
  const [open, setOpen] = useState(false)

  if (!open) {
    return (
      <Button
        onClick={() => setOpen(true)}
        className="fixed bottom-4 right-4 z-40 shadow-lg"
        variant="secondary"
        aria-expanded={false}
        aria-controls="demo-panel"
      >
        <FlaskConical aria-hidden="true" />
        Demo controls
      </Button>
    )
  }

  return (
    <section
      id="demo-panel"
      aria-labelledby="demo-panel-title"
      className="fixed inset-x-4 bottom-4 z-40 flex flex-col gap-4 rounded-xl border border-border bg-card p-4 shadow-xl sm:left-auto sm:w-80"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <h2 id="demo-panel-title" className="flex items-center gap-2 text-sm font-semibold">
            <FlaskConical className="size-4 text-warning" aria-hidden="true" />
            Demo controls
          </h2>
          <p className="text-xs text-muted-foreground">NEXT_PUBLIC_DEMO_MODE=true</p>
        </div>
        <Button variant="ghost" size="icon" className="size-8" onClick={() => setOpen(false)}>
          <X aria-hidden="true" />
          <span className="sr-only">Close demo controls</span>
        </Button>
      </div>

      <div className="flex items-center justify-between gap-3">
        <Label htmlFor="demo-mock">Mock streaming</Label>
        <Switch id="demo-mock" checked={config.mockStreaming} onCheckedChange={(v) => demoStore.set({ mockStreaming: v })} />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="demo-status">Simulated status</Label>
        <Select
          value={String(config.simulatedStatus)}
          onValueChange={(v) => demoStore.set({ simulatedStatus: (v === 'none' ? 'none' : Number(v)) as SimulatedStatus })}
          disabled={!config.mockStreaming}
        >
          <SelectTrigger id="demo-status" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUS_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="demo-chunks">Fail after N chunks</Label>
        <Input
          id="demo-chunks"
          type="number"
          min={0}
          max={200}
          value={config.failAfterChunks}
          onChange={(e) => demoStore.set({ failAfterChunks: Math.max(0, Math.min(200, Number(e.target.value) || 0)) })}
          disabled={!config.mockStreaming}
          aria-describedby="demo-chunks-hint"
        />
        <p id="demo-chunks-hint" className="text-xs leading-relaxed text-muted-foreground">
          0 fails before the first token (HTTP error). Higher values fail mid-stream with an SSE error event.
        </p>
      </div>

      <div className="flex items-center justify-between gap-3">
        <Label htmlFor="demo-disconnect">Simulate network disconnect</Label>
        <Switch
          id="demo-disconnect"
          checked={config.simulateDisconnect}
          onCheckedChange={(v) => demoStore.set({ simulateDisconnect: v })}
          disabled={!config.mockStreaming}
        />
      </div>

      <div className="flex items-center justify-between gap-3">
        <Label htmlFor="demo-first-only">Fail first attempt only</Label>
        <Switch
          id="demo-first-only"
          checked={config.failFirstAttemptOnly}
          onCheckedChange={(v) => demoStore.set({ failFirstAttemptOnly: v })}
          disabled={!config.mockStreaming}
        />
      </div>

      <Button variant="outline" size="sm" onClick={() => demoStore.reset()}>
        <RotateCcw aria-hidden="true" />
        Reset demo state
      </Button>
    </section>
  )
}
