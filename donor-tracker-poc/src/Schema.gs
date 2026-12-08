/**
 * Sheet layout and picklists. Each tab in the spreadsheet is a table whose
 * first row is exactly the column list below. Add columns at the END of a
 * list and re-run setup(); it appends missing headers without moving data.
 */
const SCHEMA = {
  Donors: [
    'id', 'firstName', 'lastName', 'organization', 'donorType',
    'email', 'phone', 'address', 'city', 'state', 'zip',
    'tribalAffiliation', 'preferredContact', 'doNotContact', 'anonymous',
    'notes', 'createdAt', 'updatedAt'
  ],
  Donations: [
    'id', 'donorId', 'date', 'amount', 'method', 'fund', 'campaign', 'type',
    'inKindDescription', 'acknowledged', 'acknowledgedAt', 'receiptNumber',
    'notes', 'createdAt', 'updatedAt', 'grantId'
  ],
  Funds: ['id', 'name', 'description', 'goal', 'active'],
  Grants: [
    'id', 'funderId', 'title', 'fund', 'status', 'amountRequested', 'amountAwarded',
    'applicationDue', 'submittedDate', 'decisionDate', 'startDate', 'endDate',
    'funderContact', 'restrictions', 'notes', 'createdAt', 'updatedAt'
  ],
  // Reports, applications and other dates owed to a funder. A grant can have many.
  GrantDeadlines: ['id', 'grantId', 'kind', 'dueDate', 'done', 'doneDate', 'notes']
};

const OPTIONS = {
  donorType: ['Individual', 'Tribal Nation', 'Foundation', 'Corporation', 'Government', 'Other'],
  preferredContact: ['Email', 'Phone', 'Mail', 'In person'],
  method: ['Check', 'Cash', 'Card', 'ACH / Bank transfer', 'Online', 'Stock', 'In-kind'],
  donationType: ['One-time gift', 'Recurring', 'Pledge payment', 'Grant', 'In-kind', 'Event'],
  // In pipeline order. Awarded and later require an awarded amount.
  grantStatus: ['Prospect', 'Writing', 'Submitted', 'Awarded', 'Active', 'Closed', 'Declined'],
  deadlineKind: ['Application', 'Interim report', 'Final report', 'Renewal', 'Site visit', 'Other']
};

/** Grant statuses that mean the money was awarded. */
const AWARDED_STATUSES = ['Awarded', 'Active', 'Closed'];

/** Seeded on first setup; edit freely in the Funds tab or the app. */
const DEFAULT_FUNDS = [
  { name: 'General Operating', description: 'Unrestricted support', goal: 0 },
  { name: 'Language Revitalization', description: 'Language classes, immersion camps, materials', goal: 0 },
  { name: 'Youth & Scholarships', description: 'Scholarships and youth programs', goal: 0 },
  { name: 'Elders Program', description: 'Elder care, meals, and transportation', goal: 0 },
  { name: 'Food Sovereignty', description: 'Traditional foods, gardens, and food access', goal: 0 },
  { name: 'Emergency Relief', description: 'Rapid-response assistance for families', goal: 0 }
];

/** Columns stored as booleans. */
const BOOL_COLS = ['doNotContact', 'anonymous', 'acknowledged', 'active', 'done'];
/** Columns stored as numbers. */
const NUM_COLS = ['amount', 'goal', 'amountRequested', 'amountAwarded'];
/** Columns stored as yyyy-MM-dd date strings. */
const DATE_COLS = [
  'date', 'acknowledgedAt', 'applicationDue', 'submittedDate', 'decisionDate',
  'startDate', 'endDate', 'dueDate', 'doneDate'
];
