import { useEffect, useState } from 'react';
import { Box, Alert, Dialog, DialogTitle, DialogContent, DialogActions, Button, TextField, MenuItem } from '@mui/material';
import { GridColDef } from '@mui/x-data-grid';
import { api } from '../../api/client';
import PageHeader from '../../components/common/PageHeader';
import DocumentTable from '../../components/common/DocumentTable';

interface Entry {
  id: string; createdAt: string; userEmail?: string; action: string; entityType: string; entityId?: string;
  details?: string; changes?: { documentNumber?: string; reason?: string; effects?: unknown; snapshot?: unknown } | null;
}

const TYPES = ['', 'DeliveryNote', 'GRN', 'SalesInvoice', 'PurchaseInvoice'];

export default function DeletedDocumentsPage() {
  const [rows, setRows] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [entityType, setEntityType] = useState('');
  const [view, setView] = useState<Entry | null>(null);

  useEffect(() => {
    setLoading(true);
    api.get<{ data: Entry[] }>('/audit-log', { params: { action: 'DELETED', pageSize: 100, entityType: entityType || undefined } })
      .then((r) => setRows(r.data.data))
      .catch(() => setError('Failed to load deleted documents (requires accounts admin permission)'))
      .finally(() => setLoading(false));
  }, [entityType]);

  const columns: GridColDef[] = [
    { field: 'createdAt', headerName: 'Deleted at', width: 170, valueFormatter: (v) => new Date(v as string).toLocaleString() },
    { field: 'entityType', headerName: 'Document type', width: 150 },
    { field: 'documentNumber', headerName: 'Number', width: 150, valueGetter: (_, r) => (r as Entry).changes?.documentNumber ?? '-' },
    { field: 'reason', headerName: 'Reason / details', flex: 1, minWidth: 220, valueGetter: (_, r) => (r as Entry).changes?.reason ?? (r as Entry).details },
    { field: 'userEmail', headerName: 'Deleted by', width: 190 },
  ];

  return (
    <Box>
      <PageHeader title="Deleted Documents" subtitle="Every deleted document: who, when, why, reversal entries and a snapshot">
        <TextField select size="small" label="Type" value={entityType} onChange={(e) => setEntityType(e.target.value)} sx={{ minWidth: 180 }}>
          {TYPES.map((t) => <MenuItem key={t || 'all'} value={t}>{t || 'All'}</MenuItem>)}
        </TextField>
      </PageHeader>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      <DocumentTable rows={rows} columns={columns} loading={loading} onRowClick={(id) => setView(rows.find((r) => r.id === id) ?? null)} />
      <Dialog open={!!view} onClose={() => setView(null)} maxWidth="md" fullWidth>
        <DialogTitle>{view?.entityType} {view?.changes?.documentNumber}</DialogTitle>
        <DialogContent>
          <Box component="pre" sx={{ fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
            {view ? `${view.details ?? ''}\n\n${JSON.stringify(view.changes, null, 2)}` : ''}
          </Box>
        </DialogContent>
        <DialogActions><Button onClick={() => setView(null)}>Close</Button></DialogActions>
      </Dialog>
    </Box>
  );
}
