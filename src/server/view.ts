/** Role view of the shop document. v2 has no per-role redaction: every member sees everything. */
import type { ShopState } from '../domain/index.js';

export type Role = 'owner' | 'manager' | 'staff';

export interface StateView {
  revision: number;
  role: Role;
  redacted: false;
  state: ShopState;
}

export const viewFor = (state: ShopState, role: Role): StateView => ({
  revision: state.revision,
  role,
  redacted: false,
  state,
});
