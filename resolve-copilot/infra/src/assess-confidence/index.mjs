/*
 * Deterministic confidence assessment for the human-in-the-loop POC.
 *
 * The seeded case is deliberately missing the paid shipping service level
 * needed to apply POL-SHIP-07. That ambiguity makes the model recommendation
 * non-actionable, so the workflow returns a low confidence score and routes it
 * to L2. In a production implementation this function is the seam where a
 * calibrated model/rubric evaluator can replace the seeded rule.
 */

export async function handler(event = {}) {
  if (event.reviewScenario === 'ambiguous_shipping_refund' || event.caseId === 'case-1850') {
    return {
      reviewRequired: true,
      confidence: 0.42,
      riskLevel: 'high',
      reasonCodes: ['MISSING_ELIGIBILITY_FACT', 'POLICY_AMBIGUITY'],
      summary: 'The policy permits a refund only when the paid shipping service is verified, but that fact is missing from the case.',
    }
  }

  return {
    reviewRequired: false,
    confidence: 0.94,
    riskLevel: 'medium',
    reasonCodes: [],
    summary: 'The recommendation passed the POC confidence threshold.',
  }
}
