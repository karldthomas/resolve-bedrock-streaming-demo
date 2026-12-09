import { CaseWorkspace } from '@/components/workspace/case-workspace'
import { MOCK_CASES } from '@/lib/mock-data'

export function generateStaticParams() {
  return MOCK_CASES.map((supportCase) => ({ caseId: supportCase.id }))
}

export default async function CasePage({ params }: { params: Promise<{ caseId: string }> }) {
  const { caseId } = await params
  return <CaseWorkspace caseId={caseId} />
}
