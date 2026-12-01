import { useEffect, useState } from 'react';
import {
  Alert, Box, Button, Checkbox, CircularProgress, Divider, FormControlLabel, Grid, MenuItem,
  Paper, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import { api, apiErrorMessage } from '../../api/client';
import PageHeader from '../../components/common/PageHeader';
import { useAuth } from '../../context/AuthContext';
import { todayISO } from '../../utils/date';

type Policy = 'ALLOW' | 'WARN' | 'BLOCK';
interface PostingSettings {
  cogsEnabled: boolean; cogsStartDate: string | null;
  negativeStockPolicy: Policy; negativeFundPolicy: Policy;
  cashAccountCodes: string[]; arWriteOffMax: number; apWriteOffMax: number;
  vatAutoSettleOnFinalize: boolean; roundingTolerance: number;
}
interface SettingsStatus { migrationApplied: boolean; settings: PostingSettings; defaults: PostingSettings }
interface ValuationRow { productId: string; sku: string; name: string; quantity: number; unitCost: number; costSource: string; value: number; negative: boolean }
interface Valuation { costingReady: boolean; totalValue: number; rows: ValuationRow[] }
interface ClosingResult { preview: boolean; journal?: string; glInventoryBalance: number; closingStockValue: number; adjustment: number; entry: string }

const POLICIES: { value: Policy; label: string }[] = [
  { value: 'WARN', label: 'Warn (ask to confirm)' },
  { value: 'BLOCK', label: 'Block' },
  { value: 'ALLOW', label: 'Allow silently' },
];
const fmt = (n: number) => Number(n ?? 0).toLocaleString('en-AE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Posting controls: COGS switch, negative stock/cash policies, write-off limits, costing and closing stock. */
export default function PostingSettingsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin';
  const [status, setStatus] = useState<SettingsStatus | null>(null);
  const [form, setForm] = useState<PostingSettings | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [saving, setSaving] = useState(false);
  const [valuation, setValuation] = useState<Valuation | null>(null);
  const [closing, setClosing] = useState({ date: todayISO(), closingValue: 0, useCosting: false, offsetCode: '5100', reason: '' });
  const [closingResult, setClosingResult] = useState<ClosingResult | null>(null);
  const [initPreview, setInitPreview] = useState<{ count: number } | null>(null);

  const load = async () => {
    try {
      const res = await api.get<SettingsStatus>('/accounts/posting-settings');
      setStatus(res.data);
      setForm({ ...res.data.settings });
    } catch (err) { setError(apiErrorMessage(err, 'Failed to load posting settings')); }
  };
  useEffect(() => { load(); }, []);

  const save = async () => {
    if (!form) return;
    if (form.cogsEnabled && !form.cogsStartDate) { setError('Set the COGS start date before enabling COGS'); return; }
    if (form.cogsEnabled && !status?.settings.cogsEnabled
      && !window.confirm(`Turn on COGS posting for stock-outs dated ${form.cogsStartDate} or later?\n\nDo this only after month-end closing, the closing-stock journal and the costing initialisation.`)) return;
    setSaving(true); setError(''); setSuccess('');
    try {
      await api.put('/accounts/posting-settings', form);
      setSuccess('Posting settings saved');
      await load();
    } catch (err) { setError(apiErrorMessage(err, 'Failed to save settings')); } finally { setSaving(false); }
  };

  const loadValuation = async () => {
    try { setValuation((await api.get<Valuation>('/accounts/inventory/valuation')).data); } catch (err) { setError(apiErrorMessage(err, 'Failed to load valuation')); }
  };

  const initialise = async (preview: boolean) => {
    setError(''); setSuccess('');
    if (!preview && !window.confirm('Set opening average costs from purchase history (net of discounts) for items without a cost? No journals are posted.')) return;
    try {
      const res = await api.post<{ preview: boolean; count?: number; written?: number }>('/accounts/inventory/costing/initialise', { mode: 'PURCHASE_HISTORY', preview });
      if (preview) setInitPreview({ count: res.data.count ?? 0 });
      else { setSuccess(`Opening costs set for ${res.data.written ?? 0} item(s)`); setInitPreview(null); loadValuation(); }
    } catch (err) { setError(apiErrorMessage(err, 'Costing initialisation failed')); }
  };

  const runClosing = async (preview: boolean) => {
    setError(''); setSuccess('');
    if (!preview && !window.confirm('Post the closing stock adjustment journal?')) return;
    try {
      const res = await api.post<ClosingResult>('/accounts/inventory/closing-stock', { ...closing, preview });
      setClosingResult(res.data);
      if (!preview) setSuccess(`Closing stock posted (${res.data.journal})`);
    } catch (err) { setError(apiErrorMessage(err, 'Closing stock failed')); }
  };

  if (!status || !form) return <Box>{error ? <Alert severity="error">{error}</Alert> : <CircularProgress />}</Box>;
  const set = (patch: Partial<PostingSettings>) => setForm({ ...form, ...patch });

  return (
    <Box>
      <PageHeader title="Posting Settings" subtitle="Controls for automatic journals, cash/bank and stock" />
      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>{error}</Alert>}
      {success && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setSuccess('')}>{success}</Alert>}
      {!status.migrationApplied && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          The database update for posting controls (20261201000000_posting_controls) is not applied yet.
          Defaults are in force (COGS off, warnings on) and settings cannot be changed until it is applied.
        </Alert>
      )}

      <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
        <Typography variant="subtitle1" fontWeight={700} gutterBottom>Cost of goods sold</Typography>
        <Grid container spacing={2} alignItems="center">
          <Grid item xs={12} sm={4}>
            <FormControlLabel label="Post COGS on delivery (moving average)" disabled={!isAdmin || !status.migrationApplied}
              control={<Checkbox checked={form.cogsEnabled} onChange={(e) => set({ cogsEnabled: e.target.checked })} />} />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField fullWidth size="small" type="date" label="COGS start date" InputLabelProps={{ shrink: true }}
              disabled={!isAdmin || !status.migrationApplied} value={form.cogsStartDate ?? ''}
              onChange={(e) => set({ cogsStartDate: e.target.value || null })}
              helperText="First day of the next open period. Earlier documents are never re-posted." />
          </Grid>
        </Grid>
      </Paper>

      <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
        <Typography variant="subtitle1" fontWeight={700} gutterBottom>Controls</Typography>
        <Grid container spacing={2}>
          <Grid item xs={12} sm={6} md={3}>
            <TextField fullWidth select size="small" label="Negative stock on delivery" value={form.negativeStockPolicy}
              disabled={!isAdmin || !status.migrationApplied} onChange={(e) => set({ negativeStockPolicy: e.target.value as Policy })}>
              {POLICIES.map((p) => <MenuItem key={p.value} value={p.value}>{p.label}</MenuItem>)}
            </TextField>
          </Grid>
          <Grid item xs={12} sm={6} md={3}>
            <TextField fullWidth select size="small" label="Cash/bank going negative" value={form.negativeFundPolicy}
              disabled={!isAdmin || !status.migrationApplied} onChange={(e) => set({ negativeFundPolicy: e.target.value as Policy })}>
              {POLICIES.map((p) => <MenuItem key={p.value} value={p.value}>{p.label}</MenuItem>)}
            </TextField>
          </Grid>
          <Grid item xs={12} sm={6} md={3}>
            <TextField fullWidth size="small" label="Cash account codes" value={form.cashAccountCodes.join(', ')}
              disabled={!isAdmin || !status.migrationApplied}
              onChange={(e) => set({ cashAccountCodes: e.target.value.split(',').map((c) => c.trim()).filter(Boolean) })}
              helperText="Other 10xx accounts are treated as bank" />
          </Grid>
          <Grid item xs={12} sm={6} md={3}>
            <TextField fullWidth size="small" type="number" label="Rounding tolerance" value={form.roundingTolerance}
              disabled={!isAdmin || !status.migrationApplied}
              onChange={(e) => set({ roundingTolerance: parseFloat(e.target.value) || 0 })}
              helperText="Auto documents only; posted to 5390" />
          </Grid>
          <Grid item xs={12} sm={6} md={3}>
            <TextField fullWidth size="small" type="number" label="Max AR write-off per invoice" value={form.arWriteOffMax}
              disabled={!isAdmin || !status.migrationApplied} onChange={(e) => set({ arWriteOffMax: parseFloat(e.target.value) || 0 })}
              helperText="0 disables" />
          </Grid>
          <Grid item xs={12} sm={6} md={3}>
            <TextField fullWidth size="small" type="number" label="Max AP write-off per invoice" value={form.apWriteOffMax}
              disabled={!isAdmin || !status.migrationApplied} onChange={(e) => set({ apWriteOffMax: parseFloat(e.target.value) || 0 })}
              helperText="0 disables" />
          </Grid>
          <Grid item xs={12} sm={6} md={6}>
            <FormControlLabel label="Post VAT settlement automatically when a VAT return is finalized" disabled={!isAdmin || !status.migrationApplied}
              control={<Checkbox checked={form.vatAutoSettleOnFinalize} onChange={(e) => set({ vatAutoSettleOnFinalize: e.target.checked })} />} />
          </Grid>
        </Grid>
        <Box sx={{ mt: 2 }}>
          <Button variant="contained" disabled={!isAdmin || saving || !status.migrationApplied} onClick={save}>
            {saving ? <CircularProgress size={20} /> : 'Save settings'}
          </Button>
          {!isAdmin && <Typography variant="caption" sx={{ ml: 2 }}>Only an Admin can change these settings.</Typography>}
        </Box>
      </Paper>

      <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
        <Typography variant="subtitle1" fontWeight={700} gutterBottom>Stock costing</Typography>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mb: 1 }}>
          <Button variant="outlined" size="small" onClick={loadValuation}>Show stock valuation</Button>
          <Button variant="outlined" size="small" disabled={!isAdmin || !status.migrationApplied} onClick={() => initialise(true)}>Preview opening costs</Button>
          {initPreview && (
            <Button variant="contained" size="small" onClick={() => initialise(false)}>Set opening costs for {initPreview.count} line(s)</Button>
          )}
        </Box>
        {valuation && (
          <>
            <Typography variant="body2" sx={{ mb: 1 }}>
              Total {fmt(valuation.totalValue)} · {valuation.rows.filter((r) => r.negative).length} item(s) with negative stock
              {!valuation.costingReady && ' · costing tables not applied, product cost price used'}
            </Typography>
            <Table size="small">
              <TableHead><TableRow><TableCell>SKU</TableCell><TableCell>Item</TableCell><TableCell align="right">Qty</TableCell><TableCell align="right">Unit cost</TableCell><TableCell>Source</TableCell><TableCell align="right">Value</TableCell></TableRow></TableHead>
              <TableBody>
                {valuation.rows.filter((r) => r.quantity !== 0).map((r) => (
                  <TableRow key={`${r.productId}`} sx={r.negative ? { bgcolor: 'error.50' } : undefined}>
                    <TableCell>{r.sku}</TableCell><TableCell>{r.name}</TableCell>
                    <TableCell align="right">{r.quantity}</TableCell><TableCell align="right">{fmt(r.unitCost)}</TableCell>
                    <TableCell>{r.costSource}</TableCell><TableCell align="right">{fmt(r.value)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </>
        )}
      </Paper>

      <Paper variant="outlined" sx={{ p: 2 }}>
        <Typography variant="subtitle1" fontWeight={700} gutterBottom>Closing stock adjustment</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          Brings GL inventory (1200) to the counted closing stock value. Preview first; posting needs an Admin and a reason.
        </Typography>
        <Grid container spacing={2}>
          <Grid item xs={12} sm={3}>
            <TextField fullWidth size="small" type="date" label="As of" InputLabelProps={{ shrink: true }} value={closing.date}
              onChange={(e) => setClosing({ ...closing, date: e.target.value })} />
          </Grid>
          <Grid item xs={12} sm={3}>
            <TextField fullWidth size="small" type="number" label="Closing stock value" value={closing.closingValue}
              disabled={closing.useCosting} onChange={(e) => setClosing({ ...closing, closingValue: parseFloat(e.target.value) || 0 })} />
          </Grid>
          <Grid item xs={12} sm={3}>
            <TextField fullWidth select size="small" label="Offset account" value={closing.offsetCode}
              onChange={(e) => setClosing({ ...closing, offsetCode: e.target.value })}>
              <MenuItem value="5100">5100 Cost of Goods Sold</MenuItem>
              <MenuItem value="5105">5105 Inventory Adjustments</MenuItem>
            </TextField>
          </Grid>
          <Grid item xs={12} sm={3}>
            <FormControlLabel label="Use costing valuation" control={<Checkbox checked={closing.useCosting} onChange={(e) => setClosing({ ...closing, useCosting: e.target.checked })} />} />
          </Grid>
          <Grid item xs={12}>
            <TextField fullWidth size="small" label="Reason" value={closing.reason} onChange={(e) => setClosing({ ...closing, reason: e.target.value })} />
          </Grid>
        </Grid>
        <Box sx={{ display: 'flex', gap: 1, mt: 2 }}>
          <Button variant="outlined" onClick={() => runClosing(true)}>Preview</Button>
          <Button variant="contained" color="warning" disabled={!isAdmin || !closingResult?.preview || closing.reason.trim().length < 5}
            onClick={() => runClosing(false)}>Post adjustment</Button>
        </Box>
        {closingResult && (
          <>
            <Divider sx={{ my: 2 }} />
            <Typography variant="body2">
              GL inventory {fmt(closingResult.glInventoryBalance)} → closing stock {fmt(closingResult.closingStockValue)} ·
              adjustment {fmt(closingResult.adjustment)} · {closingResult.entry}
              {closingResult.journal ? ` · posted ${closingResult.journal}` : ' (preview)'}
            </Typography>
          </>
        )}
      </Paper>
    </Box>
  );
}
