import { useMemo, useState, type FormEvent } from 'react';
import { Download, Landmark, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import type { Account, AccountType } from '../types';
import { useBloom } from '../store/BloomProvider';
import { useFormat } from '../components/useFormat';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  FormGrid,
  IconButton,
  InfoNote,
  Input,
  Modal,
  PageHeader,
  SectionTitle,
  SegmentedControl,
  Select,
} from '../components/ui';
import { CompositionBar, DonutChart, chartColor, groupOther } from '../components/charts';
import { ASSET_KINDS, LIABILITY_KINDS } from '../lib/constants';
import { uid } from '../lib/format';
import { accountsCsv } from '../lib/csv';
import { csvErrorMessage, exportCsv } from '../lib/exports';
import { summarizeNetWorth } from '../lib/calc';

type TypeFilter = 'all' | AccountType;

interface AccountForm {
  name: string;
  type: AccountType;
  kind: string;
  balance: string;
}

const emptyForm = (): AccountForm => ({
  name: '',
  type: 'Asset',
  kind: ASSET_KINDS[0],
  balance: '',
});

export function AccountsPage() {
  const { state, update, toast, confirm } = useBloom();
  const { money, settings } = useFormat();

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<AccountForm>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const summary = useMemo(() => summarizeNetWorth(state.accounts), [state.accounts]);

  const assetSegments = useMemo(() => {
    const byKind = new Map<string, number>();
    for (const account of state.accounts) {
      if (account.type !== 'Asset') continue;
      byKind.set(account.kind || 'Other asset', (byKind.get(account.kind || 'Other asset') ?? 0) + Math.max(0, account.balance));
    }
    const raw = [...byKind.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([label, value], index) => ({ label, value, color: chartColor(index) }));
    return groupOther(raw, 5);
  }, [state.accounts]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return [...state.accounts]
      .filter((account) => {
        if (typeFilter !== 'all' && account.type !== typeFilter) return false;
        if (query && !`${account.name} ${account.kind}`.toLowerCase().includes(query)) return false;
        return true;
      })
      .sort((a, b) => (a.type === b.type ? b.balance - a.balance : a.type === 'Asset' ? -1 : 1));
  }, [state.accounts, search, typeFilter]);

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm());
    setErrors({});
    setFormOpen(true);
  };

  const openEdit = (account: Account) => {
    setEditingId(account.id);
    setForm({ name: account.name, type: account.type, kind: account.kind, balance: String(account.balance) });
    setErrors({});
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditingId(null);
  };

  const kinds = form.type === 'Asset' ? ASSET_KINDS : LIABILITY_KINDS;

  const onTypeChange = (next: AccountType) => {
    const options = next === 'Asset' ? ASSET_KINDS : LIABILITY_KINDS;
    setForm((current) => ({
      ...current,
      type: next,
      kind: options.includes(current.kind) ? current.kind : options[0],
    }));
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    const name = form.name.trim();
    const balance = Number(form.balance);
    if (!name) next.name = 'Give this account a name, e.g. HDFC Savings.';
    if (form.balance.trim() === '' || !Number.isFinite(balance) || balance < 0) {
      next.balance = form.type === 'Asset' ? 'Enter the account balance (zero or more).' : 'Enter the amount owed (zero or more).';
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const cleanBalance = Math.round(balance * 100) / 100;
    if (editingId) {
      update((current) => ({
        ...current,
        accounts: current.accounts.map((account) =>
          account.id === editingId
            ? { ...account, name, type: form.type, kind: form.kind, balance: cleanBalance, isDemo: false }
            : account,
        ),
      }));
      toast('Account updated.');
    } else {
      const record: Account = { id: uid('acc'), name, type: form.type, kind: form.kind, balance: cleanBalance };
      update((current) => ({ ...current, accounts: [...current.accounts, record] }));
      toast(`${form.type === 'Asset' ? 'Asset' : 'Liability'} added to your balance sheet.`);
    }
    closeForm();
  };

  const onDelete = async (account: Account) => {
    const ok = await confirm({
      title: 'Delete this account?',
      message: (
        <>
          <strong>{account.name}</strong> ({money(account.balance)}) will be removed from your net worth calculation.
        </>
      ),
      confirmLabel: 'Delete account',
      tone: 'danger',
    });
    if (!ok) return;
    update((current) => ({ ...current, accounts: current.accounts.filter((item) => item.id !== account.id) }));
    toast('Account deleted.', 'info');
  };

  const onExport = () => {
    if (state.accounts.length === 0) {
      toast('No accounts to export yet.', 'info');
      return;
    }
    const ok = exportCsv('accounts', accountsCsv(state));
    toast(ok ? `Exported ${state.accounts.length} account${state.accounts.length === 1 ? '' : 's'} to CSV.` : csvErrorMessage(), ok ? 'success' : 'error');
  };

  return (
    <div className="page">
      <PageHeader
        title="Accounts & Net Worth"
        description="A clear view of what you own and what you owe."
        actions={
          <>
            <Button variant="secondary" icon={<Download size={16} />} onClick={onExport}>
              Export CSV
            </Button>
            <Button variant="primary" icon={<Plus size={17} />} onClick={openCreate}>
              Add account
            </Button>
          </>
        }
      />

      <div className="stat-grid stat-grid-3">
        <div className="mini-stat mini-stat-success">
          <span className="mini-stat-label">Total assets</span>
          <strong>{money(summary.assets)}</strong>
          <span className="mini-stat-hint">{state.accounts.filter((a) => a.type === 'Asset').length} asset account(s)</span>
        </div>
        <div className="mini-stat mini-stat-warning">
          <span className="mini-stat-label">Total liabilities</span>
          <strong>{money(summary.liabilities)}</strong>
          <span className="mini-stat-hint">{state.accounts.filter((a) => a.type === 'Liability').length} liability account(s)</span>
        </div>
        <div className={`mini-stat ${summary.netWorth >= 0 ? 'mini-stat-primary' : 'mini-stat-danger'}`}>
          <span className="mini-stat-label">Net worth</span>
          <strong>{money(summary.netWorth)}</strong>
          <span className="mini-stat-hint">Assets minus liabilities</span>
        </div>
      </div>

      {state.debts.length > 0 && (
        <InfoNote tone="neutral" title="Debt payoff balances live separately">
          You’re tracking {state.debts.length} debt{state.debts.length === 1 ? '' : 's'} on the Debt Payoff page. Add them here as
          liability accounts too if you want them included in net worth.
        </InfoNote>
      )}

      <div className="dash-grid dash-grid-2">
        <Card className="chart-card">
          <SectionTitle title="Asset allocation" subtitle="How your assets are spread across account types" />
          <DonutChart
            segments={assetSegments}
            formatValue={money}
            centerLabel="Assets"
            ariaLabel="Asset allocation by account type"
            emptyMessage="Add an asset account to see your allocation."
            size={184}
          />
        </Card>
        <Card className="chart-card">
          <SectionTitle title="Owning vs owing" subtitle="Your gross assets compared with total liabilities" />
          <CompositionBar
            ariaLabel={`Assets ${money(summary.assets)}, liabilities ${money(summary.liabilities)}`}
            formatValue={money}
            parts={[
              { label: 'Assets', value: summary.assets, color: 'var(--chart-1)' },
              { label: 'Liabilities', value: summary.liabilities, color: 'var(--chart-2)' },
            ]}
          />
          <p className="chart-foot-note">
            {summary.assets + summary.liabilities === 0
              ? 'Add your accounts to build a live balance sheet. Net worth updates instantly as balances change.'
              : summary.netWorth >= 0
                ? `For every ${money(100)} you own, you owe about ${money(summary.assets > 0 ? (summary.liabilities / summary.assets) * 100 : 0)}. Your net worth is ${money(summary.netWorth)}.`
                : `Liabilities currently exceed assets by ${money(Math.abs(summary.netWorth))}. Paying down high-interest debt has the biggest impact.`}
          </p>
        </Card>
      </div>

      <Card className="table-card">
        <div className="table-toolbar">
          <div className="input-with-icon toolbar-search">
            <Search size={16} aria-hidden="true" />
            <Input
              type="search"
              placeholder="Search accounts or types…"
              aria-label="Search accounts"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <SegmentedControl<TypeFilter>
            ariaLabel="Filter accounts by type"
            value={typeFilter}
            onChange={setTypeFilter}
            options={[
              { value: 'all', label: 'All' },
              { value: 'Asset', label: 'Assets' },
              { value: 'Liability', label: 'Liabilities' },
            ]}
          />
        </div>
        {state.accounts.length === 0 ? (
          <EmptyState
            icon={<Landmark size={24} />}
            title="No accounts yet"
            description="Add savings accounts, fixed deposits, investments, property or loans to see your net worth come together."
            action={
              <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate}>
                Add your first account
              </Button>
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyState compact icon={<Search size={22} />} title="No accounts match" description="Try another search or filter." />
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <caption className="sr-only">Asset and liability accounts</caption>
              <thead>
                <tr>
                  <th scope="col">Account</th>
                  <th scope="col">Type</th>
                  <th scope="col">Category</th>
                  <th scope="col" className="num">Balance</th>
                  <th scope="col" className="actions-col"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((account) => (
                  <tr key={account.id}>
                    <td data-label="Account">
                      <div className="cell-title">
                        {account.name}
                        {account.isDemo && <Badge tone="neutral" className="sample-chip">Sample</Badge>}
                      </div>
                    </td>
                    <td data-label="Type">
                      <Badge tone={account.type === 'Asset' ? 'success' : 'warning'} dot>{account.type}</Badge>
                    </td>
                    <td data-label="Category">{account.kind}</td>
                    <td className={`num amount ${account.type === 'Asset' ? 'amount-in' : 'amount-out'}`} data-label="Balance">
                      {account.type === 'Asset' ? money(account.balance) : `−${money(account.balance)}`}
                    </td>
                    <td className="row-actions">
                      <IconButton label={`Edit ${account.name}`} size="sm" onClick={() => openEdit(account)}>
                        <Pencil size={15} />
                      </IconButton>
                      <IconButton label={`Delete ${account.name}`} size="sm" onClick={() => void onDelete(account)}>
                        <Trash2 size={15} />
                      </IconButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={formOpen}
        onClose={closeForm}
        title={editingId ? 'Edit account' : 'Add account'}
        description="Assets add to your net worth; liabilities are subtracted."
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={closeForm}>Cancel</Button>
            <Button variant="primary" type="submit" form="account-form">
              {editingId ? 'Save changes' : 'Add account'}
            </Button>
          </>
        }
      >
        <form id="account-form" onSubmit={onSubmit} noValidate>
          <FormGrid cols={2}>
            <Field label="Account type" htmlFor="account-type" className="span-2">
              <SegmentedControl<AccountType>
                ariaLabel="Account type"
                fullWidth
                value={form.type}
                onChange={onTypeChange}
                options={[
                  { value: 'Asset', label: 'Asset — what you own' },
                  { value: 'Liability', label: 'Liability — what you owe' },
                ]}
              />
            </Field>
            <Field label="Account name" htmlFor="account-name" error={errors.name} required className="span-2">
              <Input
                id="account-name"
                placeholder={form.type === 'Asset' ? 'e.g. HDFC Savings Account' : 'e.g. Home loan — SBI'}
                value={form.name}
                maxLength={60}
                onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                data-autofocus
              />
            </Field>
            <Field label="Category" htmlFor="account-kind" required>
              <Select
                id="account-kind"
                value={form.kind}
                onChange={(event) => setForm((current) => ({ ...current, kind: event.target.value }))}
              >
                {kinds.map((kind) => (
                  <option key={kind} value={kind}>{kind}</option>
                ))}
              </Select>
            </Field>
            <Field
              label={form.type === 'Asset' ? `Current balance (${settings.currency})` : `Amount owed (${settings.currency})`}
              htmlFor="account-balance"
              error={errors.balance}
              required
            >
              <Input
                id="account-balance"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                placeholder="0"
                value={form.balance}
                onChange={(event) => setForm((current) => ({ ...current, balance: event.target.value }))}
              />
            </Field>
          </FormGrid>
          <p className="form-hint form-hint-block">
            {form.type === 'Asset'
              ? 'Use the latest available balance. Update it whenever you review your finances.'
              : 'Enter the outstanding amount as a positive number. Bloom subtracts it from your assets.'}
          </p>
        </form>
      </Modal>
    </div>
  );
}
