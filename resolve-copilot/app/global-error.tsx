'use client'

export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: 'system-ui, sans-serif', padding: 32 }}>
        <h1>Resolve Copilot could not load</h1>
        <p>An unexpected error occurred.</p>
        <button type="button" onClick={reset}>
          Reload
        </button>
      </body>
    </html>
  )
}
