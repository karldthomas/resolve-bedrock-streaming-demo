import Link from 'next/link'
import { Button } from '@/components/ui/button'

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <div className="flex flex-col items-center gap-3 text-center">
        <p className="font-mono text-sm text-muted-foreground">404</p>
        <h1 className="text-xl font-semibold">Page not found</h1>
        <Button variant="outline" nativeButton={false} render={<Link href="/cases" />}>
          Back to active cases
        </Button>
      </div>
    </main>
  )
}
