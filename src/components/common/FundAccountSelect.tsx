import { useEffect, useState } from 'react';
import { MenuItem, TextField } from '@mui/material';
import { api } from '../../api/client';

export interface FundAccountOption { id: string; code: string; name: string; kind?: 'CASH' | 'BANK' }

/** Methods that settle through a non-fund account (owner current account, AP); no cash/bank pick needed. */
export const NON_FUND_METHODS = ['OWNER_PERSONAL', 'ACCOUNTS_PAYABLE'];

export const fundKindFor = (method: string): 'CASH' | 'BANK' => (method === 'CASH' ? 'CASH' : 'BANK');

interface Props {
  method: string;
  value: string;
  onChange: (id: string) => void;
  label?: string;
  size?: 'small' | 'medium';
}

/**
 * Cash/bank account picker that only lists accounts matching the payment method
 * (CASH -> cash accounts, other methods -> bank accounts). The API rejects a
 * mismatch, so the first matching account is picked automatically.
 */
export default function FundAccountSelect({ method, value, onChange, label = 'Paid From (Cash / Bank)', size }: Props) {
  const [accounts, setAccounts] = useState<FundAccountOption[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    api.get<FundAccountOption[]>('/accounts/fund-accounts')
      .then((r) => setAccounts(r.data))
      .catch(() => setAccounts([]))
      .finally(() => setLoaded(true));
  }, []);

  const nonFund = NON_FUND_METHODS.includes(method);
  const options = accounts.filter((a) => !a.kind || a.kind === fundKindFor(method));

  useEffect(() => {
    if (!loaded) return;
    if (nonFund) { if (value) onChange(''); return; }
    if (!options.some((a) => a.id === value)) onChange(options[0]?.id || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, method, accounts.length]);

  if (nonFund) return null;
  return (
    <TextField fullWidth select required size={size} label={label} value={options.some((a) => a.id === value) ? value : ''}
      onChange={(e) => onChange(e.target.value)}
      error={loaded && !value}
      helperText={loaded && !options.length ? 'No matching account. Add one in Chart of Accounts (10xx)' : (method === 'CASH' ? 'Cash accounts only' : 'Bank accounts only')}>
      {options.map((a) => <MenuItem key={a.id} value={a.id}>{a.code} — {a.name}</MenuItem>)}
    </TextField>
  );
}
