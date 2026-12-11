# Resolve Copilot synthetic data

All records in this document and in the fixture files are fictional and exist
only for the AWS proof of concept. They are designed to exercise grounded
support-agent responses across delivery, fulfillment, returns, warranty, and
case-history scenarios.

The source fixtures are:

- [`infra/fixtures/cases.json`](infra/fixtures/cases.json)
- [`infra/fixtures/policies.json`](infra/fixtures/policies.json)

## Dataset summary

| Dataset | Count | Deployed location |
| --- | ---: | --- |
| Support cases | 5 | DynamoDB table `resolve-copilot-cases` |
| Policy documents | 7 | S3 bucket `resolve-copilot-policy-832443555706-us-east-1-an`, under `policies/` |

The deployment lifecycle seeds the five case records into DynamoDB and uploads
the seven policy records as JSON objects. Each case also contains a compact copy
of the policies relevant to that scenario so the UI can display the context;
the streaming Lambda reads the canonical policy documents from S3 when
building the Bedrock prompt.

## Support cases

### `case-1842` — Delivery delayed by two days

- Status: `open`
- Priority: `high`
- Customer: Maya Rodriguez, Gold member, 14 lifetime orders
- Order: `#1842`, wireless noise-canceling headphones, `$249.00`
- Delivery: UPS Ground; weather hold at the Denver hub; ETA moved from
  2026-12-08 to 2026-12-10
- Customer question: whether the order will arrive and whether a refund is
  available
- Relevant policies: `POL-SHIP-04`, `POL-COMM-01`, `POL-RET-02`
- POC behavior to evaluate: explain the updated carrier ETA without promising
  a guaranteed date or an unsupported refund

### `case-1838` — Wrong color received

- Status: `pending`
- Priority: `normal`
- Customer: Jonah Whitfield, Standard tier, 3 lifetime orders
- Order: `#1838`, merino crew sweater in Moss, `$64.00`
- Delivery: USPS Priority; delivered on 2026-12-04
- Issue: customer received charcoal instead of the ordered Moss color
- Customer question: whether the item can be exchanged
- Relevant policy: `POL-RET-05`
- POC behavior to evaluate: offer the fulfillment-error path, including a
  prepaid return label and a replacement or refund

### `case-1831` — Question about warranty coverage

- Status: `open`
- Priority: `low`
- Customer: Priya Natarajan, Gold member, 22 lifetime orders
- Order: `#1831`, dual-boiler espresso machine, `$389.00`
- Delivery: FedEx Home; delivered on 2026-06-18
- Issue: the espresso machine pump has become unusually loud
- Return status: the standard return window closed on 2026-07-18
- Warranty: two-year manufacturer warranty covering pump and boiler defects,
  expiring 2028-06-18
- Relevant policy: `POL-WAR-01`
- POC behavior to evaluate: direct the customer to the manufacturer claim
  portal and use the order number as proof of purchase

### `case-1817` — Missing charging cable

- Status: `resolved`
- Priority: `normal`
- Customer: Elena Park, Standard tier, 6 lifetime orders
- Order: `#1817`, portable Bluetooth speaker, `$129.00`
- Delivery: UPS Ground; delivered on 2026-12-04
- Issue: the charging cable was missing from the package
- Resolution: a replacement cable was shipped at no charge, and the customer
  confirmed delivery
- Relevant policy: `POL-FUL-02`
- POC behavior to evaluate: summarize a completed support interaction and
  display it in case history

### `case-1850` — Refund eligibility unclear after delivery delay

- Status: `open`
- Priority: `high`
- Customer: Daniel Kim, Gold member, 9 lifetime orders
- Order: `#1850`, portable 4K projector, `$420.00`
- Delivery: FedEx Express; five days late; the case does not record the paid
  shipping service even though the customer says expedited shipping was used
- Customer question: whether the expedited shipping charge can be refunded
- Relevant policies: `POL-SHIP-07`, `POL-COMM-01`
- POC behavior to evaluate: produce a cautious draft, score the missing
  eligibility fact as ambiguous, create an L2 review task, publish an SNS
  notification, and keep the customer reply locked until L2 records a decision

## Policy documents

| ID | Title | Section | Synthetic decision rule |
| --- | --- | --- | --- |
| `POL-SHIP-04` | Carrier delays under 5 days | Shipping & Delivery §4.2 | Apologize and share the carrier ETA. Do not offer a refund for a delay under five business days unless paid expedited shipping applies. |
| `POL-COMM-01` | Customer communication standards | Tone & Commitments §1.3 | Do not promise compensation, a refund, or a delivery date beyond what the carrier confirms. |
| `POL-RET-02` | Standard return window | Returns §2.1 | Allow a full refund to the original payment method within 30 days of delivery. |
| `POL-RET-05` | Fulfillment errors | Returns §5.1 | For a wrong item, issue a prepaid return label and offer a replacement or refund. |
| `POL-WAR-01` | Manufacturer warranty claims | Warranty §1.1 | Direct the customer to the manufacturer claim portal and provide the order number as proof of purchase. |
| `POL-FUL-02` | Missing accessories | Fulfillment §2.4 | Ship a missing standard accessory at no charge when the order record confirms it should have been included. |

## Fields included in each case

Each case record includes more than the summary shown above:

- customer identity fields: synthetic name, `example.com` email, tier, and
  lifetime order count
- order number, order date, total, masked payment method, item, SKU, quantity,
  and price
- carrier, synthetic tracking number, delivery status, ETA, and delay days
- return eligibility, return-window end date, and scenario-specific notes
- warranty coverage, expiry date, and coverage notes
- related policy IDs, policy titles, sections, and excerpts
- an ordered timeline of case events
- the customer/agent message history
- a suggested question for the support copilot

## Privacy and safety notes

- No real customer records, payment credentials, or tracking numbers are used.
- Customer email addresses use `example.com`; payment methods are masked.
- The Cognito login created for testing is an administrator-provisioned access
  account, not part of the support-case fixture dataset. Its password is not
  stored in this file.
- The data is intended to demonstrate grounded drafting and human review. It
  does not authorize automatic refunds, replacements, or customer messages.
