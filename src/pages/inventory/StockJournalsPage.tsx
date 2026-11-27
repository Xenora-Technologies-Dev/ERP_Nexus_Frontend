import { useEffect, useMemo, useState } from 'react';
import {
  Box, Button, Alert, Dialog, DialogTitle, DialogContent, DialogActions, TextField, MenuItem, IconButton,
  Table, TableHead, TableRow, TableCell, TableBody, Paper, Typography, Checkbox, FormControlLabel, Chip,
} from '@mui/material';
import { GridColDef } from '@mui/x-data-grid';
import { Add, Delete, Visibility } from '@mui/icons-material';
import { api } from '../../api/client';
import PageHeader from '../../components/common/PageHeader';
import DocumentTable from '../../components/common/DocumentTable';

interface Product { id: string; sku: string; name: string; unit: string }
interface Warehouse { id: string; name: string }
interface JournalLine {
  id?: string; lineNo: number; groupNo: number; direction: 'OUT' | 'IN'; productSku: string; productName: string;
  unit: string; quantity: number | string; conversionFactor: number | string; rate: number | string; value: number | string;
  stockBefore?: number; stockAfter?: number;
}
interface StockJournal {
  id: string; documentNumber: string; date: string; status: string; reason: string; notes?: string;
  warehouseName?: string; totalValue: number | string; createdByName?: string; cancelReason?: string;
  lines: JournalLine[];
}
interface Plan { lines: JournalLine[]; warnings: string[]; totalValue: number }
interface ConvRow { fromProductId: string; toProductId: string; fromQty: string; conversionFactor: string; rate: string; notes: string }

const emptyRow = (): ConvRow => ({ fromProductId: '', toProductId: '', fromQty: '', conversionFactor: '1', rate: '', notes: '' });
const today = () => new Date().toISOString().slice(0, 10);
const errMsg = (e: unknown) =>
  (e as { response?: { data?: { error?: string } } })?.response?.data?.error || 'Request failed';

function LinesTable({ lines, showStock }: { lines: JournalLine[]; showStock?: boolean }) {
  return (
    <Table size="small">
      <TableHead>
        <TableRow>
          <TableCell>#</TableCell><TableCell>Dir</TableCell><TableCell>SKU</TableCell><TableCell>Product</TableCell>
          <TableCell align="right">Qty</TableCell><TableCell>Unit</TableCell><TableCell align="right">Factor</TableCell>
          <TableCell align="right">Rate</TableCell><TableCell align="right">Value</TableCell>
          {showStock && <><TableCell align="right">Stock before</TableCell><TableCell align="right">Stock after</TableCell></>}
        </TableRow>
      </TableHead>
      <TableBody>
        {lines.map((l) => (
          <TableRow key={`${l.lineNo}-${l.direction}`}>
            <TableCell>{l.groupNo}</TableCell>
            <TableCell><Chip size="small" label={l.direction} color={l.direction === 'IN' ? 'success' : 'warning'} /></TableCell>
            <TableCell>{l.productSku}</TableCell><TableCell>{l.productName}</TableCell>
            <TableCell align="right">{Number(l.quantity).toFixed(3)}</TableCell><TableCell>{l.unit}</TableCell>
            <TableCell align="right">{Number(l.conversionFactor)}</TableCell>
            <TableCell align="right">{Number(l.rate).toFixed(4)}</TableCell>
            <TableCell align="right">{Number(l.value).toFixed(2)}</TableCell>
            {showStock && <>
              <TableCell align="right">{l.stockBefore}</TableCell>
              <TableCell align="right" sx={{ color: (l.stockAfter ?? 0) < 0 ? 'error.main' : undefined }}>{l.stockAfter}</TableCell>
            </>}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export default function StockJournalsPage() {
  const [rows, setRows] = useState<StockJournal[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(today());
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [allowNegative, setAllowNegative] = useState(false);
  const [conv, setConv] = useState<ConvRow[]>([emptyRow()]);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  const [view, setView] = useState<StockJournal | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const load = async () => {
    setLoading(true);
    try {
      const [j, p, w] = await Promise.all([
        api.get<StockJournal[]>('/inventory/stock-journals'),
        api.get<Product[]>('/inventory/products', { params: { active: 'true' } }),
        api.get<Warehouse[]>('/inventory/warehouses'),
      ]);
      setRows(j.data); setProducts(p.data); setWarehouses(w.data);
    } catch (e) { setError(errMsg(e)); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const payload = () => ({
    date, reason, notes: notes || undefined, warehouseId: warehouseId || undefined, allowNegativeStock: allowNegative,
    conversions: conv.map((c) => ({
      fromProductId: c.fromProductId, toProductId: c.toProductId, fromQty: Number(c.fromQty),
      conversionFactor: Number(c.conversionFactor), ...(c.rate !== '' ? { rate: Number(c.rate) } : {}),
      ...(c.notes ? { notes: c.notes } : {}),
    })),
  });

  const setRow = (i: number, patch: Partial<ConvRow>) => {
    setPlan(null);
    setConv((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  };

  const onFromChange = async (i: number, id: string) => {
    setRow(i, { fromProductId: id });
    try {
      const r = await api.get<{ rate: number }>(`/inventory/stock-journals/default-rate/${id}`);
      setRow(i, { fromProductId: id, rate: r.data.rate ? String(r.data.rate) : '' });
    } catch { /* optional default only */ }
  };

  const preview = async () => {
    setFormError(''); setBusy(true);
    try { setPlan((await api.post<Plan>('/inventory/stock-journals/preview', payload())).data); }
    catch (e) { setFormError(errMsg(e)); } finally { setBusy(false); }
  };

  const post = async () => {
    if (!window.confirm('Post this stock journal? Stock balances will change. It can only be undone by cancelling (reversal).')) return;
    setFormError(''); setBusy(true);
    try {
      const r = await api.post<{ journal: StockJournal }>('/inventory/stock-journals', payload());
      setSuccess(`Posted ${r.data.journal.documentNumber}`);
      setOpen(false); resetForm(); load();
    } catch (e) { setFormError(errMsg(e)); } finally { setBusy(false); }
  };

  const resetForm = () => {
    setDate(today()); setReason(''); setNotes(''); setWarehouseId(''); setAllowNegative(false);
    setConv([emptyRow()]); setPlan(null); setFormError('');
  };

  const cancelJournal = async () => {
    if (!view) return;
    if (!window.confirm(`Cancel ${view.documentNumber}? A reversal journal will be posted.`)) return;
    try {
      await api.post(`/inventory/stock-journals/${view.id}/cancel`, { reason: cancelReason });
      setSuccess(`Cancelled ${view.documentNumber}`); setView(null); setCancelReason(''); load();
    } catch (e) { setError(errMsg(e)); }
  };

  const columns: GridColDef[] = [
    { field: 'documentNumber', headerName: 'Number', width: 150 },
    { field: 'date', headerName: 'Date', width: 110, valueFormatter: (v) => new Date(v as string).toLocaleDateString() },
    { field: 'status', headerName: 'Status', width: 110 },
    { field: 'reason', headerName: 'Reason', flex: 1, minWidth: 200 },
    {
      field: 'items', headerName: 'Items', width: 220,
      valueGetter: (_, row) => (row as StockJournal).lines.map((l) => `${l.direction === 'OUT' ? '-' : '+'}${Number(l.quantity)} ${l.productSku}`).join(', '),
    },
    { field: 'totalValue', headerName: 'Value', width: 110, type: 'number', valueFormatter: (v) => Number(v).toFixed(2) },
    { field: 'createdByName', headerName: 'By', width: 150 },
    {
      field: 'actions', headerName: '', width: 60, sortable: false,
      renderCell: ({ row }) => <IconButton size="small" onClick={() => setView(row as StockJournal)}><Visibility fontSize="small" /></IconButton>,
    },
  ];

  return (
    <Box>
      <PageHeader title="Stock Journal" subtitle="Item reclassification / unit conversion (e.g. CTN to KG) without editing posted bills"
        actionLabel="New Stock Journal" onAction={() => { resetForm(); setOpen(true); }} />
      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>{error}</Alert>}
      {success && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setSuccess('')}>{success}</Alert>}
      <DocumentTable rows={rows} columns={columns} loading={loading} />

      <Dialog open={open} onClose={() => setOpen(false)} maxWidth="lg" fullWidth>
        <DialogTitle>New Stock Journal</DialogTitle>
        <DialogContent>
          {formError && <Alert severity="error" sx={{ mb: 2 }}>{formError}</Alert>}
          <Box sx={{ display: 'flex', gap: 2, mt: 1, flexWrap: 'wrap' }}>
            <TextField size="small" type="date" label="Date" value={date} onChange={(e) => { setDate(e.target.value); setPlan(null); }} InputLabelProps={{ shrink: true }} />
            <TextField size="small" select label="Warehouse" value={warehouseId} onChange={(e) => { setWarehouseId(e.target.value); setPlan(null); }} sx={{ minWidth: 200 }}>
              <MenuItem value="">Default</MenuItem>
              {warehouses.map((w) => <MenuItem key={w.id} value={w.id}>{w.name}</MenuItem>)}
            </TextField>
            <TextField size="small" label="Reason" required value={reason} onChange={(e) => setReason(e.target.value)} sx={{ flex: 1, minWidth: 280 }} />
          </Box>
          <TextField size="small" label="Notes" fullWidth multiline minRows={2} value={notes} onChange={(e) => setNotes(e.target.value)} sx={{ mt: 2 }} />

          <Typography variant="subtitle2" sx={{ mt: 3, mb: 1 }}>Conversions (OUT of FROM item, IN to TO item = qty x factor, same value)</Typography>
          <Paper variant="outlined">
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>From item (OUT)</TableCell><TableCell>Qty</TableCell><TableCell>Factor</TableCell>
                  <TableCell>To item (IN)</TableCell><TableCell>IN qty</TableCell><TableCell>Rate (per FROM unit)</TableCell>
                  <TableCell>Line note</TableCell><TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {conv.map((c, i) => {
                  const to = productById.get(c.toProductId);
                  const inQty = Number(c.fromQty || 0) * Number(c.conversionFactor || 0);
                  return (
                    <TableRow key={i}>
                      <TableCell sx={{ minWidth: 220 }}>
                        <TextField size="small" select fullWidth value={c.fromProductId} onChange={(e) => onFromChange(i, e.target.value)}>
                          {products.map((p) => <MenuItem key={p.id} value={p.id}>{p.sku} - {p.name} ({p.unit})</MenuItem>)}
                        </TextField>
                      </TableCell>
                      <TableCell><TextField size="small" type="number" value={c.fromQty} onChange={(e) => setRow(i, { fromQty: e.target.value })} sx={{ width: 100 }} /></TableCell>
                      <TableCell><TextField size="small" type="number" value={c.conversionFactor} onChange={(e) => setRow(i, { conversionFactor: e.target.value })} sx={{ width: 80 }} /></TableCell>
                      <TableCell sx={{ minWidth: 220 }}>
                        <TextField size="small" select fullWidth value={c.toProductId} onChange={(e) => setRow(i, { toProductId: e.target.value })}>
                          {products.map((p) => <MenuItem key={p.id} value={p.id}>{p.sku} - {p.name} ({p.unit})</MenuItem>)}
                        </TextField>
                      </TableCell>
                      <TableCell>{inQty ? `${inQty} ${to?.unit ?? ''}` : '-'}</TableCell>
                      <TableCell><TextField size="small" type="number" value={c.rate} onChange={(e) => setRow(i, { rate: e.target.value })} sx={{ width: 110 }} /></TableCell>
                      <TableCell><TextField size="small" value={c.notes} onChange={(e) => setRow(i, { notes: e.target.value })} /></TableCell>
                      <TableCell>
                        <IconButton size="small" disabled={conv.length === 1} onClick={() => { setPlan(null); setConv(conv.filter((_, idx) => idx !== i)); }}><Delete fontSize="small" /></IconButton>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Paper>
          <Button startIcon={<Add />} sx={{ mt: 1 }} onClick={() => { setPlan(null); setConv([...conv, emptyRow()]); }}>Add line</Button>
          <Box sx={{ mt: 1 }}>
            <FormControlLabel control={<Checkbox checked={allowNegative} onChange={(e) => setAllowNegative(e.target.checked)} />}
              label="Allow FROM item stock to go negative (pending purchases still to be entered)" />
          </Box>

          {plan && (
            <Box sx={{ mt: 2 }}>
              <Typography variant="subtitle2">Preview (nothing posted yet) - total value {plan.totalValue.toFixed(2)}</Typography>
              {plan.warnings.map((w) => <Alert key={w} severity="warning" sx={{ my: 1 }}>{w}</Alert>)}
              <Paper variant="outlined"><LinesTable lines={plan.lines} showStock /></Paper>
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(false)}>Close</Button>
          <Button variant="outlined" onClick={preview} disabled={busy}>Preview</Button>
          <Button variant="contained" onClick={post} disabled={busy || !plan}>Post</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={!!view} onClose={() => setView(null)} maxWidth="lg" fullWidth>
        <DialogTitle>{view?.documentNumber} - {view?.status}</DialogTitle>
        <DialogContent>
          {view && (
            <>
              <Typography variant="body2">Date: {new Date(view.date).toLocaleDateString()} | Warehouse: {view.warehouseName} | By: {view.createdByName}</Typography>
              <Typography variant="body2" sx={{ mb: 2 }}>Reason: {view.reason}{view.notes ? ` | Notes: ${view.notes}` : ''}{view.cancelReason ? ` | Cancelled: ${view.cancelReason}` : ''}</Typography>
              <Paper variant="outlined"><LinesTable lines={view.lines} /></Paper>
              {view.status === 'POSTED' && (
                <TextField size="small" fullWidth label="Cancel reason (posts a reversal journal)" value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)} sx={{ mt: 2 }} />
              )}
            </>
          )}
        </DialogContent>
        <DialogActions>
          {view?.status === 'POSTED' && <Button color="error" disabled={cancelReason.trim().length < 3} onClick={cancelJournal}>Cancel via reversal</Button>}
          <Button onClick={() => setView(null)}>Close</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
