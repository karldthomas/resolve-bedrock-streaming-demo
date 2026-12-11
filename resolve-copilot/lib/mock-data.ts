import type { CaseSummary, SupportCase } from './types'

export const MOCK_CASES: SupportCase[] = [
  {
    id: 'case-1842',
    conversationId: 'conv-42',
    status: 'open',
    priority: 'high',
    subject: 'Delivery delayed by two days',
    openedAt: '2026-12-09T08:14:00Z',
    customer: {
      name: 'Maya Rodriguez',
      email: 'maya.rodriguez@example.com',
      tier: 'Gold member',
      lifetimeOrders: 14,
    },
    order: {
      number: '#1842',
      placedAt: '2026-12-02T16:40:00Z',
      total: '$249.00',
      paymentMethod: 'Visa •• 4417',
      items: [
        {
          name: 'Wireless noise-canceling headphones',
          sku: 'AUD-NC700-BLK',
          qty: 1,
          price: '$249.00',
        },
      ],
    },
    delivery: {
      carrier: 'UPS Ground',
      trackingNumber: '1Z 84F 29A 03 1842 7712',
      status: 'delayed',
      originalEta: '2026-12-08',
      updatedEta: '2026-12-10',
      delayDays: 2,
    },
    returns: {
      eligible: true,
      windowEndsAt: '2027-01-09',
      note: '30-day return window starts at delivery. Item must be unopened or in like-new condition.',
    },
    warranty: {
      coverage: '1-year manufacturer limited warranty',
      expiresAt: '2027-12-10',
      note: 'Begins on delivery date. Covers defects, not shipping delays.',
    },
    policies: [
      {
        id: 'POL-SHIP-04',
        title: 'Carrier delays under 5 days',
        section: 'Shipping & Delivery §4.2',
        excerpt:
          'Agents may apologize and share the updated carrier ETA. Refunds are not offered for delays under 5 business days unless the order includes paid expedited shipping.',
      },
      {
        id: 'POL-COMM-01',
        title: 'Customer communication standards',
        section: 'Tone & Commitments §1.3',
        excerpt:
          'Do not promise compensation, refunds, or delivery dates beyond what the carrier has confirmed.',
      },
      {
        id: 'POL-RET-02',
        title: 'Standard return window',
        section: 'Returns §2.1',
        excerpt:
          'Items may be returned within 30 days of delivery for a full refund to the original payment method.',
      },
    ],
    timeline: [
      { id: 't1', label: 'Order placed', detail: 'Standard shipping (free)', at: '2026-12-02T16:40:00Z', tone: 'neutral' },
      { id: 't2', label: 'Payment captured', detail: 'Visa •• 4417 · $249.00', at: '2026-12-02T16:41:00Z', tone: 'positive' },
      { id: 't3', label: 'Shipped from Reno, NV', detail: 'UPS Ground', at: '2026-12-04T11:05:00Z', tone: 'positive' },
      { id: 't4', label: 'Carrier delay reported', detail: 'Weather hold at Denver hub', at: '2026-12-07T21:30:00Z', tone: 'attention' },
      { id: 't5', label: 'ETA updated to Dec 10', detail: 'Previously Dec 8', at: '2026-12-08T06:12:00Z', tone: 'attention' },
      { id: 't6', label: 'Customer contacted support', detail: 'Via email', at: '2026-12-09T08:14:00Z', tone: 'neutral' },
    ],
    messages: [
      {
        id: 'm1',
        author: 'customer',
        name: 'Maya Rodriguez',
        body: "Hi, my headphones (order #1842) were supposed to arrive yesterday and tracking still says in transit. I need them for a flight on Friday. What's going on?",
        sentAt: '2026-12-09T08:14:00Z',
      },
      {
        id: 'm2',
        author: 'system',
        name: 'Auto-reply',
        body: 'Thanks for reaching out. An agent will respond shortly.',
        sentAt: '2026-12-09T08:14:30Z',
      },
      {
        id: 'm3',
        author: 'customer',
        name: 'Maya Rodriguez',
        body: 'Also, if it is going to be late, can I just get a refund?',
        sentAt: '2026-12-09T08:21:00Z',
      },
    ],
    suggestedQuestion: 'What should I tell the customer about the delayed delivery?',
  },
  {
    id: 'case-1838',
    conversationId: 'conv-39',
    status: 'pending',
    priority: 'normal',
    subject: 'Wrong color received',
    openedAt: '2026-12-08T19:02:00Z',
    customer: { name: 'Jonah Whitfield', email: 'jonah.w@example.com', tier: 'Standard', lifetimeOrders: 3 },
    order: {
      number: '#1838',
      placedAt: '2026-11-29T10:12:00Z',
      total: '$64.00',
      paymentMethod: 'PayPal',
      items: [{ name: 'Merino crew sweater — Moss', sku: 'APP-MER-MOS-M', qty: 1, price: '$64.00' }],
    },
    delivery: {
      carrier: 'USPS Priority',
      trackingNumber: '9400 1118 9922 3838 0021',
      status: 'delivered',
      originalEta: '2026-12-04',
      updatedEta: '2026-12-04',
      delayDays: 0,
    },
    returns: { eligible: true, windowEndsAt: '2027-01-03', note: 'Fulfillment error: prepaid return label may be issued.' },
    warranty: { coverage: 'Not applicable', expiresAt: '—', note: 'Apparel is covered by the return policy only.' },
    policies: [
      {
        id: 'POL-RET-05',
        title: 'Fulfillment errors',
        section: 'Returns §5.1',
        excerpt: 'When the wrong item ships, issue a prepaid label and offer a replacement or refund.',
      },
    ],
    timeline: [
      { id: 't1', label: 'Order placed', at: '2026-11-29T10:12:00Z', tone: 'neutral' },
      { id: 't2', label: 'Delivered', at: '2026-12-04T14:40:00Z', tone: 'positive' },
      { id: 't3', label: 'Customer contacted support', at: '2026-12-08T19:02:00Z', tone: 'neutral' },
    ],
    messages: [
      {
        id: 'm1',
        author: 'customer',
        name: 'Jonah Whitfield',
        body: 'I ordered the moss green sweater but received charcoal. Can I swap it?',
        sentAt: '2026-12-08T19:02:00Z',
      },
    ],
    suggestedQuestion: 'How should I handle the wrong color that was shipped?',
  },
  {
    id: 'case-1831',
    conversationId: 'conv-33',
    status: 'open',
    priority: 'low',
    subject: 'Question about warranty coverage',
    openedAt: '2026-12-08T13:47:00Z',
    customer: { name: 'Priya Natarajan', email: 'priya.n@example.com', tier: 'Gold member', lifetimeOrders: 22 },
    order: {
      number: '#1831',
      placedAt: '2026-06-14T09:00:00Z',
      total: '$389.00',
      paymentMethod: 'Amex •• 1009',
      items: [{ name: 'Espresso machine, dual boiler', sku: 'KIT-ESP-DB2', qty: 1, price: '$389.00' }],
    },
    delivery: {
      carrier: 'FedEx Home',
      trackingNumber: '7781 2290 1831',
      status: 'delivered',
      originalEta: '2026-06-18',
      updatedEta: '2026-06-18',
      delayDays: 0,
    },
    returns: { eligible: false, windowEndsAt: '2026-07-18', note: 'Return window closed on Jul 18, 2026.' },
    warranty: { coverage: '2-year manufacturer warranty', expiresAt: '2028-06-18', note: 'Covers pump and boiler defects.' },
    policies: [
      {
        id: 'POL-WAR-01',
        title: 'Manufacturer warranty claims',
        section: 'Warranty §1.1',
        excerpt: 'Direct customers to the manufacturer claim portal and share the order number as proof of purchase.',
      },
    ],
    timeline: [
      { id: 't1', label: 'Order placed', at: '2026-06-14T09:00:00Z', tone: 'neutral' },
      { id: 't2', label: 'Delivered', at: '2026-06-18T15:20:00Z', tone: 'positive' },
      { id: 't3', label: 'Customer contacted support', at: '2026-12-08T13:47:00Z', tone: 'neutral' },
    ],
    messages: [
      {
        id: 'm1',
        author: 'customer',
        name: 'Priya Natarajan',
        body: 'My espresso machine pump has gotten very loud. Is this covered?',
        sentAt: '2026-12-08T13:47:00Z',
      },
    ],
    suggestedQuestion: 'Is the pump noise covered under warranty, and what are the next steps?',
  },
  {
    id: 'case-1850',
    conversationId: 'conv-50',
    status: 'open',
    priority: 'high',
    subject: 'Refund eligibility unclear after delivery delay',
    openedAt: '2026-12-10T14:22:00Z',
    reviewScenario: 'ambiguous_shipping_refund',
    customer: { name: 'Daniel Kim', email: 'daniel.kim@example.com', tier: 'Gold member', lifetimeOrders: 9 },
    order: {
      number: '#1850',
      placedAt: '2026-12-04T10:18:00Z',
      total: '$420.00',
      paymentMethod: 'Visa •• 7731',
      items: [{ name: 'Portable 4K projector', sku: 'VID-PROJ-4K', qty: 1, price: '$420.00' }],
    },
    delivery: {
      carrier: 'FedEx Express',
      trackingNumber: '7845 1100 1850',
      status: 'delayed',
      originalEta: '2026-12-06',
      updatedEta: '2026-12-11',
      delayDays: 5,
    },
    returns: {
      eligible: true,
      windowEndsAt: '2027-01-10',
      note: '30-day return window starts at delivery. Item must be unopened or in like-new condition.',
    },
    warranty: {
      coverage: '1-year manufacturer limited warranty',
      expiresAt: '2027-12-11',
      note: 'Begins on delivery date. Covers defects, not shipping delays.',
    },
    policies: [
      {
        id: 'POL-SHIP-07',
        title: 'Expedited delivery refunds',
        section: 'Shipping & Delivery §4.5',
        excerpt: 'A refund of paid expedited shipping may be issued when the committed date is missed, but the order record must verify the paid service level.',
      },
      {
        id: 'POL-COMM-01',
        title: 'Customer communication standards',
        section: 'Tone & Commitments §1.3',
        excerpt: 'Do not promise compensation, refunds, or delivery dates beyond what the carrier has confirmed.',
      },
    ],
    timeline: [
      { id: 't1', label: 'Order placed', detail: 'Shipping service not recorded in case data', at: '2026-12-04T10:18:00Z', tone: 'neutral' },
      { id: 't2', label: 'Payment captured', detail: 'Visa •• 7731 · $420.00', at: '2026-12-04T10:19:00Z', tone: 'positive' },
      { id: 't3', label: 'Carrier delay reported', detail: 'FedEx missed the original committed date', at: '2026-12-07T08:40:00Z', tone: 'attention' },
      { id: 't4', label: 'Customer contacted support', detail: 'Customer says expedited shipping was purchased', at: '2026-12-10T14:22:00Z', tone: 'attention' },
    ],
    messages: [
      {
        id: 'm1',
        author: 'customer',
        name: 'Daniel Kim',
        body: 'The projector was supposed to arrive on the 6th. I paid for expedited delivery because I need it for an event this weekend.',
        sentAt: '2026-12-10T14:22:00Z',
      },
      {
        id: 'm2',
        author: 'customer',
        name: 'Daniel Kim',
        body: 'Can you refund the expedited shipping charge?',
        sentAt: '2026-12-10T14:24:00Z',
      },
    ],
    suggestedQuestion: 'Can I approve a refund for the delayed expedited delivery?',
  },
]

export const MOCK_HISTORY: CaseSummary[] = [
  { id: 'case-1817', status: 'resolved', priority: 'normal', subject: 'Missing charging cable', openedAt: '2026-12-06T10:00:00Z', customerName: 'Elena Park', orderNumber: '#1817' },
  { id: 'case-1802', status: 'resolved', priority: 'high', subject: 'Package marked delivered, not received', openedAt: '2026-12-04T15:31:00Z', customerName: 'Marcus Hale', orderNumber: '#1802' },
  { id: 'case-1796', status: 'resolved', priority: 'low', subject: 'Change shipping address', openedAt: '2026-12-03T08:12:00Z', customerName: 'Aiko Tanaka', orderNumber: '#1796' },
  { id: 'case-1781', status: 'resolved', priority: 'normal', subject: 'Duplicate charge on statement', openedAt: '2026-12-01T17:45:00Z', customerName: 'Samuel Osei', orderNumber: '#1781' },
]

export const MOCK_REPLY_FOR: Record<string, string> = {
  'case-1842': `I found the order and the carrier update. Here's a suggested reply:

Hi Maya,

Thank you for your patience, and I'm sorry your headphones haven't arrived yet. I checked order #1842 and UPS reported a weather hold at its Denver hub on December 7. The carrier now shows an updated delivery date of Wednesday, December 10 — two days later than originally planned. You can follow the latest status with tracking number 1Z 84F 29A 03 1842 7712.

Because the delay is under five business days and the order shipped with standard shipping, it isn't eligible for a refund at this point [POL-SHIP-04]. If anything changes with the carrier, I'll let you know right away.

Once your headphones arrive, you'll also have 30 days to return them for a full refund if they're not right for you [POL-RET-02].

Thanks again for your understanding, and I hope they make it in time for your trip.

Note for agent: avoid confirming arrival before Friday — only the carrier ETA is verified [POL-COMM-01].`,
  'case-1838': `Here's a suggested reply:

Hi Jonah,

I'm sorry you received the wrong color. That's our mistake, and I'd be glad to fix it. I've prepared a prepaid return label for the charcoal sweater, and I can ship the moss green one in your size as soon as you confirm [POL-RET-05]. If you'd prefer a refund instead, just let me know.`,
  'case-1831': `Here's a suggested reply:

Hi Priya,

Thanks for reaching out about your espresso machine. Pump issues are covered under the 2-year manufacturer warranty, which runs until June 18, 2028. The quickest way to start a claim is through the manufacturer's portal, using order #1831 as your proof of purchase [POL-WAR-01]. I'm happy to send you the link and stay on this thread if you need help.`,
  'case-1850': `Here's a suggested reply:

Hi Daniel,

I'm sorry your projector missed its committed delivery date. I am checking whether the expedited shipping charge is eligible for a refund. The case notes confirm the delay, but they do not show which paid shipping service was selected, so I need a specialist to verify that detail before I promise a refund.

I'll follow up as soon as that review is complete.`,
}
