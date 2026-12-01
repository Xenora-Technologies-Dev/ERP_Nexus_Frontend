import { useEffect, useState, FormEvent, KeyboardEvent, useRef } from 'react';
import {
  Box, Dialog, DialogTitle, DialogContent, DialogActions, TextField, Button,
  Alert, CircularProgress, Grid, IconButton, Table, TableHead, TableBody, TableRow,
  TableCell, TableContainer, Paper, Typography, Autocomplete, FormControlLabel, Checkbox,
} from '@mui/material';
import { GridColDef } from '@mui/x-data-grid';
import { Add, Delete, Undo } from '@mui/icons-material';
import { api, apiErrorMessage, postWithConfirm } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import PageHeader from '../../components/common/PageHeader';
import DocumentTable from '../../components/common/DocumentTable';

interface ChartAccount { id: string; code: string; name: string; isControl?: boolean; }
interface JournalLine {
  accountId: string;
  debit: number;
  credit: number;
  description: string;
}
interface JournalEntry {
  id: string;
  documentNumber: string;
  date: string;
  description: string;
  referenceType?: string | null;
  reversals?: { id: string }[];
  originalJournalId?: string | null;
  lines: { account: ChartAccount; debit: number; credit: number }[];
}

/** Only manual / adjustment journals can be reversed here; document journals follow their document. */
const REVERSIBLE_TYPES = [null, undefined, '', 'MANUAL', 'CONTROL_ADJUSTMENT', 'CLOSING_STOCK', 'STARTUP_SAMPLE'];

const emptyLine = (): JournalLine => ({ accountId: '', debit: 0, credit: 0, description: '' });
const formatAed = (n: number) => n.toLocaleString('en-AE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function JournalPage() {
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [accounts, setAccounts] = useState<ChartAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [lines, setLines] = useState<JournalLine[]>([emptyLine(), emptyLine()]);
  const [saving, setSaving] = useState(false);
  const [reversingId, setReversingId] = useState<string | null>(null);
  const lineCountRef = useRef(2);
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin';
  const [adjustment, setAdjustment] = useState(false);
  const [reason, setReason] = useState('');

  const fetchData = async () => {
    setLoading(true);
    try {
      const [e, a] = await Promise.all([
        api.get<JournalEntry[]>('/accounts/journal'),
        api.get<ChartAccount[]>('/accounts/chart-of-accounts'),
      ]);
      setEntries(e.data);
      setAccounts(a.data);
    } catch {
      setError('Failed to load journal entries');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchData(); }, []);

  const totalDebit = lines.reduce((s, l) => s + (l.debit || 0), 0);
  const totalCredit = lines.reduce((s, l) => s + (l.credit || 0), 0);
  const diff = Math.abs(totalDebit - totalCredit);
  const isBalanced = diff < 0.01 && totalDebit > 0;

  const updateLine = (index: number, field: keyof JournalLine, value: string | number) => {
    const updated = [...lines];
    updated[index] = { ...updated[index], [field]: value };
    setLines(updated);
  };

  const addLine = () => {
    setLines([...lines, emptyLine()]);
    lineCountRef.current += 1;
  };

  const handleLineKeyDown = (e: KeyboardEvent, index: number, field: 'debit' | 'credit') => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (index === lines.length - 1) addLine();
    }
    if (e.key === 'Tab' && !e.shiftKey && field === 'credit' && index === lines.length - 1) {
      addLine();
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!isBalanced) {
      setError('Total debit must equal total credit');
      return;
    }
    setSaving(true);
    setError('');
    try {
      if (adjustment && reason.trim().length < 5) {
        setError('An adjustment needs a reason (at least 5 characters)');
        return;
      }
      // 409 NEGATIVE_FUND_WARNING asks the user and resends with confirmNegativeBalance
      await postWithConfirm(adjustment ? '/accounts/journal/adjustment' : '/accounts/journal', {
        description, date,
        ...(adjustment ? { reason: reason.trim() } : {}),
        lines: lines.filter((l) => l.accountId).map((l) => ({
          accountId: l.accountId, debit: l.debit || 0, credit: l.credit || 0, description: l.description,
        })),
      });
      setDialogOpen(false);
      setSuccess('Journal entry created');
      setLines([emptyLine(), emptyLine()]);
      fetchData();
    } catch (err: unknown) {
      setError(apiErrorMessage(err, 'Failed to create journal entry'));
    } finally {
      setSaving(false);
    }
  };

  const handleReverse = async (id: string) => {
    const why = window.prompt('Reverse this journal? The reversal is dated the same day as the original.\n\nReason:');
    if (why === null) return;
    setReversingId(id);
    setError('');
    try {
      await api.post(`/accounts/journal/${id}/reverse`, { reason: why });
      setSuccess('Reversal journal created');
      fetchData();
    } catch (err: unknown) {
      setError(apiErrorMessage(err, 'Reversal failed'));
    } finally {
      setReversingId(null);
    }
  };

  const columns: GridColDef[] = [
    { field: 'documentNumber', headerName: 'Number', width: 140 },
    { field: 'date', headerName: 'Date', width: 110, valueFormatter: (v) => new Date(v as string).toLocaleDateString('en-AE') },
    { field: 'description', headerName: 'Narration', flex: 1 },
    {
      field: 'debit', headerName: 'Debit', width: 120, type: 'number',
      valueGetter: (_, row) => (row as JournalEntry).lines.reduce((s, l) => s + Number(l.debit), 0),
      valueFormatter: (v) => formatAed(v as number),
    },
    {
      field: 'credit', headerName: 'Credit', width: 120, type: 'number',
      valueGetter: (_, row) => (row as JournalEntry).lines.reduce((s, l) => s + Number(l.credit), 0),
      valueFormatter: (v) => formatAed(v as number),
    },
    {
      field: 'actions', headerName: '', width: 100, sortable: false,
      renderCell: ({ row }) => {
        const entry = row as JournalEntry;
        const reversible = REVERSIBLE_TYPES.includes(entry.referenceType) && !entry.originalJournalId && !(entry.reversals?.length);
        if (!reversible) return null;
        return (
          <IconButton size="small" title="Reverse entry" disabled={reversingId === entry.id}
            onClick={() => handleReverse(entry.id)}>
            <Undo fontSize="small" />
          </IconButton>
        );
      },
    },
  ];

  // Control accounts (AR, AP, inventory, VAT) only through an Admin adjustment with a reason.
  const postableAccounts = adjustment ? accounts : accounts.filter((a) => !a.isControl);

  return (
    <Box>
      <PageHeader title="Journal Entries" subtitle="Manual journal vouchers (keyboard-friendly)"
        actionLabel="New Entry"
        onAction={() => { setDescription(''); setReason(''); setAdjustment(false); setLines([emptyLine(), emptyLine()]); setDialogOpen(true); }} />

      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>{error}</Alert>}
      {success && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setSuccess('')}>{success}</Alert>}

      <DocumentTable rows={entries} columns={columns} loading={loading} />

      <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} maxWidth="md" fullWidth>
        <form onSubmit={handleCreate}>
          <DialogTitle>Manual Journal Entry</DialogTitle>
          <DialogContent>
            <Grid container spacing={2} sx={{ mb: 2, mt: 0.5 }}>
              <Grid item xs={12} sm={8}>
                <TextField fullWidth required label="Narration" value={description}
                  onChange={(e) => setDescription(e.target.value)} />
              </Grid>
              <Grid item xs={12} sm={4}>
                <TextField fullWidth label="Date" type="date" value={date}
                  onChange={(e) => setDate(e.target.value)} InputLabelProps={{ shrink: true }} />
              </Grid>
              {isAdmin && (
                <Grid item xs={12} sm={4}>
                  <FormControlLabel label="Control-account adjustment (Admin)"
                    control={<Checkbox checked={adjustment} onChange={(e) => setAdjustment(e.target.checked)} />} />
                </Grid>
              )}
              {adjustment && (
                <Grid item xs={12} sm={8}>
                  <TextField fullWidth required label="Reason (kept in the audit log)" value={reason}
                    onChange={(e) => setReason(e.target.value)} helperText="Allows posting to AR, AP, inventory and VAT control accounts" />
                </Grid>
              )}
            </Grid>

            <TableContainer component={Paper} variant="outlined">
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Account</TableCell>
                    <TableCell align="right">Debit</TableCell>
                    <TableCell align="right">Credit</TableCell>
                    <TableCell>Line Description</TableCell>
                    <TableCell />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {lines.map((line, i) => (
                    <TableRow key={i}>
                      <TableCell sx={{ minWidth: 220 }}>
                        <Autocomplete
                          size="small"
                          options={postableAccounts}
                          getOptionLabel={(a) => `${a.code} - ${a.name}`}
                          value={postableAccounts.find((a) => a.id === line.accountId) ?? null}
                          onChange={(_, val) => updateLine(i, 'accountId', val?.id ?? '')}
                          renderInput={(params) => <TextField {...params} placeholder="Type code or name" />}
                        />
                      </TableCell>
                      <TableCell>
                        <TextField size="small" type="number" value={line.debit || ''}
                          onChange={(e) => updateLine(i, 'debit', parseFloat(e.target.value) || 0)}
                          onKeyDown={(e) => handleLineKeyDown(e, i, 'debit')} sx={{ width: 100 }} />
                      </TableCell>
                      <TableCell>
                        <TextField size="small" type="number" value={line.credit || ''}
                          onChange={(e) => updateLine(i, 'credit', parseFloat(e.target.value) || 0)}
                          onKeyDown={(e) => handleLineKeyDown(e, i, 'credit')} sx={{ width: 100 }} />
                      </TableCell>
                      <TableCell>
                        <TextField size="small" fullWidth value={line.description}
                          onChange={(e) => updateLine(i, 'description', e.target.value)} />
                      </TableCell>
                      <TableCell>
                        <IconButton size="small" onClick={() => setLines(lines.filter((_, idx) => idx !== i))} disabled={lines.length <= 2}>
                          <Delete fontSize="small" />
                        </IconButton>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>

            <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 2, alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
              <Button startIcon={<Add />} size="small" onClick={addLine}>Add Line (Enter)</Button>
              <Box sx={{ textAlign: 'right' }}>
                <Typography variant="body2">
                  Debit: {formatAed(totalDebit)} | Credit: {formatAed(totalCredit)}
                </Typography>
                <Typography variant="body2" color={diff > 0.01 ? 'error.main' : 'success.main'} fontWeight={700}>
                  {isBalanced ? 'Balanced' : `Difference: ${formatAed(diff)}`}
                </Typography>
              </Box>
            </Box>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={saving || !isBalanced}>
              {saving ? <CircularProgress size={20} /> : 'Post Entry'}
            </Button>
          </DialogActions>
        </form>
      </Dialog>
    </Box>
  );
}
