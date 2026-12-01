import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  Grid, MenuItem, Paper, TextField, Typography,
} from '@mui/material';
import { api, apiErrorMessage, postWithConfirm } from '../../api/client';
import FundAccountSelect from '../common/FundAccountSelect';
import { todayISO } from '../../utils/date';

interface SettlementStatus {
  filingId: string; period: string; output: number; input: number; net: number;
  settled: boolean; settlementJournal: string | null; paidOrRefunded: number;
  outstanding: number | null; direction: 'PAYABLE' | 'REFUNDABLE';
}

const fmt = (n: number | null | undefined) => Number(n ?? 0).toLocaleString('en-AE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Finalized VAT return -> transfer output/input VAT to 2210 VAT Payable (or 1310
 * VAT Receivable), then record the FTA payment or refund from a bank account.
 */
export default function VatSettlementPanel({ filingId, onChanged }: { filingId: string; onChanged?: () => void }) {
  const [status, setStatus] = useState<SettlementStatus | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [pay, setPay] = useState({ amount: 0, date: todayISO(), paymentMethod: 'BANK_TRANSFER', paymentAccountId: '', reference: '' });

  const load = useCallback(async () => {
    try {
      const res = await api.get<SettlementStatus>(`/accounts/vat-return/filings/${filingId}/settlement`);
      setStatus(res.data);
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to load VAT settlement'));
    }
  }, [filingId]);

  useEffect(() => { load(); }, [load]);

  const settle = async () => {
    if (!window.confirm('Post the VAT settlement journal (Dr 2200 output VAT / Cr 1300 input VAT / net to 2210 or 1310), dated the period end?')) return;
    setBusy(true); setError('');
    try {
      await api.post(`/accounts/vat-return/filings/${filingId}/settle`, {});
      await load(); onChanged?.();
    } catch (err) { setError(apiErrorMessage(err, 'Settlement failed')); } finally { setBusy(false); }
  };

  const recordPayment = async () => {
    setBusy(true); setError('');
    try {
      await postWithConfirm(`/accounts/vat-return/filings/${filingId}/payment`, { ...pay, amount: Number(pay.amount) });
      setPayOpen(false);
      await load(); onChanged?.();
    } catch (err) { setError(apiErrorMessage(err, 'Payment failed')); } finally { setBusy(false); }
  };

  if (!status) return error ? <Alert severity="warning" sx={{ mb: 2 }}>{error}</Alert> : null;
  const refundable = status.direction === 'REFUNDABLE';
  return (
    <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
      <Typography variant="subtitle1" fontWeight={700}>VAT settlement</Typography>
      {error && <Alert severity="error" sx={{ my: 1 }} onClose={() => setError('')}>{error}</Alert>}
      <Typography variant="body2" sx={{ mt: 1 }}>
        Output VAT {fmt(status.output)} · Input VAT {fmt(status.input)} · Net {refundable ? 'refundable' : 'payable'} {fmt(Math.abs(status.net))}
      </Typography>
      <Typography variant="body2">
        {status.settled
          ? `Settled by ${status.settlementJournal}. ${refundable ? 'Refunded' : 'Paid'} ${fmt(status.paidOrRefunded)}, outstanding ${fmt(status.outstanding)}.`
          : 'Not yet transferred to VAT Payable / Receivable.'}
      </Typography>
      <Box sx={{ display: 'flex', gap: 1, mt: 1.5 }}>
        {!status.settled && (
          <Button variant="contained" size="small" disabled={busy} onClick={settle}>
            {busy ? <CircularProgress size={18} /> : `Transfer to ${refundable ? '1310 VAT Receivable' : '2210 VAT Payable'}`}
          </Button>
        )}
        {status.settled && (status.outstanding ?? 0) > 0.009 && (
          <Button variant="outlined" size="small" disabled={busy}
            onClick={() => { setPay((p) => ({ ...p, amount: status.outstanding ?? 0 })); setPayOpen(true); }}>
            {refundable ? 'Record FTA refund received' : 'Record FTA payment'}
          </Button>
        )}
      </Box>

      <Dialog open={payOpen} onClose={() => setPayOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>{refundable ? 'FTA refund received' : 'Payment to FTA'}</DialogTitle>
        <DialogContent>
          <Grid container spacing={2} sx={{ mt: 0.5 }}>
            <Grid item xs={12} sm={6}>
              <TextField fullWidth label="Amount" type="number" value={pay.amount}
                onChange={(e) => setPay({ ...pay, amount: parseFloat(e.target.value) || 0 })}
                helperText={`Outstanding ${fmt(status.outstanding)}`} />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField fullWidth label="Date" type="date" value={pay.date} InputLabelProps={{ shrink: true }}
                onChange={(e) => setPay({ ...pay, date: e.target.value })} />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField fullWidth select label="Method" value={pay.paymentMethod}
                onChange={(e) => setPay({ ...pay, paymentMethod: e.target.value })}>
                {['BANK_TRANSFER', 'CHEQUE', 'CARD', 'CASH'].map((m) => <MenuItem key={m} value={m}>{m.replace('_', ' ')}</MenuItem>)}
              </TextField>
            </Grid>
            <Grid item xs={12} sm={6}>
              <FundAccountSelect method={pay.paymentMethod} value={pay.paymentAccountId}
                label={refundable ? 'Received Into' : 'Paid From'}
                onChange={(id) => setPay((p) => ({ ...p, paymentAccountId: id }))} />
            </Grid>
            <Grid item xs={12}>
              <TextField fullWidth label="Reference (FTA payment no.)" value={pay.reference}
                onChange={(e) => setPay({ ...pay, reference: e.target.value })} />
            </Grid>
          </Grid>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPayOpen(false)}>Cancel</Button>
          <Button variant="contained" disabled={busy || !pay.paymentAccountId || !(pay.amount > 0)} onClick={recordPayment}>
            {busy ? <CircularProgress size={18} /> : 'Post'}
          </Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
}
