import { ProtectedShell } from '@/components/shell/protected-shell'

export default function ConsoleLayout({ children }: { children: React.ReactNode }) {
  return <ProtectedShell>{children}</ProtectedShell>
}
