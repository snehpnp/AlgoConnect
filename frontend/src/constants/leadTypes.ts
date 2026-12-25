export const SEBI_LEAD_TYPES = [
  'AIF',
  'SB - Equity',
  'SB - Equity Derivative',
  'SB - Currency Derivative',
  'SB - Interest Rate Derivative',
  'SB - Debt',
  'SB - Commodity Derivative',
  'MF',
] as const;

export const IMPORT_ENTITY_TYPES = [
  { value: 'Research Analyst (RA)', label: 'Research Analyst (RA)' },
  { value: 'Investment Advisor (IA)', label: 'Investment Advisor (IA)' },
  { value: 'Sub Broker', label: 'Sub Broker' },
  { value: 'Stock Broker', label: 'Stock Broker' },
  ...SEBI_LEAD_TYPES.map((type) => ({ value: type, label: type })),
  { value: 'Manual', label: 'General / Unknown' },
] as const;
