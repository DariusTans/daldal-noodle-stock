import type { FundKind } from '@/domain';

/** One colour per fund kind, shared by the funds history and the overview money in/out chart. */
export const KIND_COLOR: Record<FundKind, string> = {
  topup: '#9bbcf0',
  storefront: '#86d3b3',
  bill: '#f29aa2',
  other: '#fbc98a',
};
