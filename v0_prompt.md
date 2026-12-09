# v0 prompt: Resolve Copilot

Build a polished responsive web app called “Resolve Copilot” for an e-commerce customer-support agent.

This is an internal agent-assist console, not a customer-facing chatbot. The app helps support agents review order details and generate an AI-assisted reply using a streaming Amazon Bedrock response.

## Tech requirements

- Next.js App Router
- TypeScript
- Tailwind CSS
- shadcn/ui
- Lucide icons
- Clean component architecture
- Use mock data and a client-side API adapter for now
- Do not build the AWS backend
- Prepare the frontend for API Gateway + Lambda + Amazon Bedrock integration later

## Authentication

- Use Amazon Cognito with sign-in only.
- Users are provisioned by an administrator.
- Include a login page with username/email and password.
- Include session persistence, protected routes, loading state, invalid credentials state, expired-session state, and sign-out.
- Do NOT include registration, account creation, password reset, “Forgot password?”, or self-service account recovery.
- Do not show links or routes for registration or password reset.
- Keep Cognito configuration in environment variables:
  - `NEXT_PUBLIC_COGNITO_USER_POOL_ID`
  - `NEXT_PUBLIC_COGNITO_CLIENT_ID`
  - `NEXT_PUBLIC_COGNITO_REGION`
- Create a small auth abstraction so Cognito can be connected later without rewriting the UI.
- If Cognito variables are missing, support a clearly marked mock-auth mode for local development.

## Visual direction

- Modern enterprise support console.
- Light neutral background with a dark navy sidebar.
- Use teal and warm orange accents.
- Spacious layout, subtle borders, restrained shadows, rounded cards.
- Prioritize readability and operational clarity over decorative marketing visuals.
- Use accessible contrast, keyboard navigation, visible focus states, and responsive layouts.
- Make the interface feel similar to a high-quality customer-service workspace.

## Main layout

1. Left sidebar:
   - Resolve Copilot logo/name
   - New case
   - Active cases
   - History
   - Settings
   - Signed-in agent identity
   - Sign out button

2. Top bar:
   - Current case ID
   - Customer name
   - Order number
   - Case status badge
   - “Escalate” action

3. Main content area:
   - Customer question/conversation panel
   - AI-generated suggested reply panel
   - Streaming status indicator
   - Copy draft button
   - “Use draft” button
   - “Send to customer” button disabled until generation completes successfully
   - Clear visual distinction between a complete draft and an interrupted draft

4. Right context panel:
   - Order details
   - Delivery status
   - Return eligibility
   - Warranty information
   - Policy sources/citations
   - Timeline of relevant order events

Use this sample case:

- Customer: Maya Rodriguez
- Order: #1842
- Product: Wireless noise-canceling headphones
- Issue: Delivery delayed by two days
- Policy: Customer may receive an apology and updated delivery information; do not promise a refund unless policy conditions are satisfied.

## Streaming behavior

Create a reusable `useCopilotStream()` hook and `copilotApi.ts` adapter.

The future endpoint will be:

```text
POST /copilot/stream
```

Request body:

```json
{
  "conversationId": "conv-42",
  "caseId": "case-1842",
  "question": "What should I tell the customer about the delayed delivery?"
}
```

Support this server-sent event contract:

```text
event: start
data: {"requestId":"req-123"}

event: token
data: {"text":"I found the order"}

event: done
data: {"complete":true,"requestId":"req-123"}

event: error
data: {"code":"MODEL_STREAM_INTERRUPTED","retryable":true,"complete":false,"requestId":"req-123"}
```

Important streaming rules:

- Render tokens progressively while the response is streaming.
- Show a subtle cursor or streaming indicator.
- Do not enable “Use draft” or “Send to customer” until `done` arrives with `complete: true`.
- If an error arrives after partial tokens, mark the draft as incomplete.
- Do not present partial output as a final answer.
- A retry must clear the partial draft and start a complete new generation.
- Do not attempt token-level resume.
- If the response fails before the first token, show a normal request error state.
- Preserve the request ID for diagnostics.

## UI states

Implement these UI states:

- Empty/no active case
- Ready to generate
- Streaming response
- Successful completed response
- Retryable mid-stream failure, such as 500 or 503
- Throttling failure, such as 429
- Non-retryable validation failure, such as 400
- Network interruption
- Session expired
- No permission/configuration error

For retryable errors:

- Show: “The draft was interrupted before it was complete.”
- Show a “Regenerate” button.
- Show retry status and attempt count if a retry is in progress.
- Make clear that the previous draft was discarded.

For non-retryable errors:

- Explain that the request could not be completed.
- Do not automatically retry.
- Offer a way to edit the question and try again.

## Developer/demo panel

Add a developer/demo panel that is visible only when `NEXT_PUBLIC_DEMO_MODE=true`:

- Toggle mock streaming on/off
- Failure after N chunks
- Simulated status code: 400, 429, 500, or 503
- Simulate network disconnect
- Reset demo state

Use mock streaming by default when the backend is unavailable, but keep the event contract identical to the future AWS implementation. Make it easy to replace the mock adapter with a real fetch-based streaming implementation.

## Quality requirements

Include:

- Loading skeletons
- Toast notifications
- Empty states
- Error boundaries
- Responsive mobile layout
- Accessible labels and keyboard support
- A small README section explaining the Cognito environment variables and how to switch between mock and real streaming

## Do not

- Add registration or account creation
- Add password reset or forgot-password UI
- Add a customer-facing chat experience
- Expose AWS credentials in the browser
- Enable sending incomplete AI-generated text
- Claim that the AWS backend is implemented
