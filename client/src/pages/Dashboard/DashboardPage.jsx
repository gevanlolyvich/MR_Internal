import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import api from '../../api/client';
import { Card, PageHeader, Spinner, EmptyState, AutoRefreshBadge } from '../../components/ui/Common';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { useAutoRefresh } from '../../hooks/useAutoRefresh';
import { RISK_LEVEL_COLORS } from '../../constants';

const TOOLTIP_STYLE = {
  borderRadius: 12,
  border: '1px solid #e2e8f0',
  boxShadow: '0 16px 32px -20px rgb(15 23 42 / 0.35)',
  fontSize: 12,
};

const FOLLOW_UP_STATUS_STYLE = {
  SELESAI: 'border-green-300 bg-green-50 text-green-700',
  BELUM_MEMADAI: 'border-amber-300 bg-amber-50 text-amber-700',
  TIDAK_DAPAT_DITINDAKLANJUTI: 'border-orange-300 bg-orange-50 text-orange-700',
  BELUM_DITANGGAPI_MR: 'border-blue-300 bg-blue-50 text-blue-700',
};

const ICON_PATHS = {
  layers: 'M4 7h16M4 12h16M4 17h10',
  check: 'M5 13l4 4L19 7',
  alert: 'M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z',
  draft: 'M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7M18.5 2.5a2.12 2.12 0 013 3L12 15l-4 1 1-4 9.5-9.5z',
  shield: 'M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7l8-4z',
  clock: 'M12 8v4l3 2M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
  user: 'M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM19 8v6M22 11h-6',
  spark: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z',
};

function Icon({ name, className = 'h-5 w-5' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d={ICON_PATHS[name] || ICON_PATHS.layers}
      />
    </svg>
  );
}

const KPI_CARDS = [
  {
    key: 'total_risk',
    label: 'Total Risk',
    description: 'Seluruh register risiko',
    icon: 'layers',
    bg: 'bg-primary-50',
    text: 'text-primary-700',
    bar: 'bg-primary-600',
  },
  {
    key: 'active_risk',
    label: 'Active Risk',
    description: 'Register sudah disetujui',
    icon: 'check',
    bg: 'bg-emerald-50',
    text: 'text-emerald-700',
    bar: 'bg-emerald-500',
  },
  {
    key: 'rejected_risk',
    label: 'Rejected Risk',
    description: 'Dikembalikan owner / MR',
    icon: 'alert',
    bg: 'bg-rose-50',
    text: 'text-rose-700',
    bar: 'bg-rose-500',
  },
  {
    key: 'draft_risk',
    label: 'Draft',
    description: 'Belum diajukan',
    icon: 'draft',
    bg: 'bg-slate-100',
    text: 'text-slate-600',
    bar: 'bg-slate-400',
  },
  {
    key: 'within_tolerance',
    label: 'Within Tolerance',
    description: 'Skor setelah mitigasi aman',
    icon: 'shield',
    bg: 'bg-teal-50',
    text: 'text-teal-700',
    bar: 'bg-teal-500',
  },
  {
    key: 'exceeds_tolerance',
    label: 'Exceeds Tolerance',
    description: 'Skor setelah mitigasi melebihi batas',
    icon: 'alert',
    bg: 'bg-orange-50',
    text: 'text-orange-700',
    bar: 'bg-orange-500',
  },
];

const WORKFLOW_CARDS = [
  {
    key: 'waiting_owner',
    label: 'Verifikasi Owner',
    description: 'Menunggu approval Risk Owner',
    icon: 'user',
    bg: 'bg-amber-50',
    text: 'text-amber-700',
    bar: 'bg-amber-500',
  },
  {
    key: 'waiting_mr_instruction',
    label: 'Instruksi MR',
    description: 'Owner approved, menunggu instruksi',
    icon: 'spark',
    bg: 'bg-violet-50',
    text: 'text-violet-700',
    bar: 'bg-violet-500',
  },
  {
    key: 'waiting_officer_followup',
    label: 'Realisasi Officer',
    description: 'Realisasi dan bukti tindak lanjut',
    icon: 'clock',
    bg: 'bg-cyan-50',
    text: 'text-cyan-700',
    bar: 'bg-cyan-500',
  },
  {
    key: 'waiting_mr',
    label: 'Penilaian MR',
    description: 'Menunggu penilaian hasil mitigasi',
    icon: 'shield',
    bg: 'bg-primary-50',
    text: 'text-primary-700',
    bar: 'bg-primary-600',
  },
];

function ChartCard({ title, description, empty, className = '', children }) {
  return (
    <Card className={clsx('overflow-hidden', className)}>
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-800">{title}</h3>
          {description && <p className="mt-0.5 text-xs text-slate-400">{description}</p>}
        </div>
        <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-primary-500" />
      </div>
      {empty ? (
        <div className="px-4">
          <EmptyState title="Belum ada data" />
        </div>
      ) : (
        <div className="h-72 px-3 pb-3 pt-4">{children}</div>
      )}
    </Card>
  );
}

function LevelDonut({ title, data, centerValue, activeLevel, onSelect }) {
  const total = data.reduce((sum, entry) => sum + (Number(entry.value) || 0), 0);
  const hasData = total > 0;
  const selectable = typeof onSelect === 'function';

  return (
    <div className="flex min-w-0 flex-col items-center">
      <p className="text-xs font-semibold text-slate-700">{title}</p>
      {hasData ? (
        <>
          <div className="relative h-36 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data}
                  dataKey="value"
                  nameKey="label"
                  innerRadius={38}
                  outerRadius={62}
                  paddingAngle={3}
                  cornerRadius={6}
                  stroke="#fff"
                  strokeWidth={2}
                >
                  {data.map((entry) => {
                    const clickable = selectable && Number(entry.value) > 0;
                    return (
                      <Cell
                        key={entry.label}
                        fill={RISK_LEVEL_COLORS[entry.label] || entry.color || '#94a3b8'}
                        fillOpacity={activeLevel && activeLevel !== entry.label ? 0.3 : 1}
                        style={{ cursor: clickable ? 'pointer' : 'default' }}
                        onClick={clickable ? () => onSelect(entry.label) : undefined}
                      />
                    );
                  })}
                </Pie>
                <Tooltip contentStyle={TOOLTIP_STYLE} />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-2xl font-bold text-slate-800">{centerValue}%</span>
              <span className="text-[10px] font-medium uppercase tracking-wide text-slate-400">Risiko</span>
            </div>
          </div>
          <ul className="mt-1 w-full space-y-1">
            {data.map((entry) => {
              const clickable = selectable && Number(entry.value) > 0;
              return (
                <li key={entry.label}>
                  <button
                    type="button"
                    disabled={!clickable}
                    onClick={() => clickable && onSelect(entry.label)}
                    className={clsx(
                      'flex w-full items-center justify-between gap-2 rounded px-1 py-0.5 text-left text-[11px] transition',
                      clickable ? 'hover:bg-slate-100' : 'cursor-default',
                      activeLevel === entry.label && 'bg-slate-100 ring-1 ring-slate-300'
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-1.5 text-slate-500">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: RISK_LEVEL_COLORS[entry.label] || entry.color || '#94a3b8' }}
                      />
                      <span className="truncate">{entry.label}</span>
                    </span>
                    <span className="font-semibold text-slate-600">{entry.value}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <div className="flex h-52 w-full items-center justify-center text-center text-xs text-slate-400">
          Belum ada data level
        </div>
      )}
    </div>
  );
}

function FollowUpStatusDonut({ items, centerValue, activeStatus, onSelect }) {
  const total = items.reduce((sum, entry) => sum + (Number(entry.value) || 0), 0);
  const hasData = total > 0;
  const selectable = typeof onSelect === 'function';

  if (!hasData) {
    return (
      <div className="flex h-52 w-full items-center justify-center text-center text-xs text-slate-400">
        Belum ada item tindak lanjut
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 sm:flex-row sm:gap-6">
      <div className="relative h-40 w-40 shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={items}
              dataKey="value"
              nameKey="label"
              innerRadius={46}
              outerRadius={72}
              paddingAngle={3}
              cornerRadius={6}
              stroke="#fff"
              strokeWidth={2}
            >
              {items.map((entry) => {
                const clickable = selectable && Number(entry.value) > 0;
                const k = entry.key || entry.label;
                return (
                  <Cell
                    key={k}
                    fill={entry.color}
                    fillOpacity={activeStatus && activeStatus !== entry.key ? 0.3 : 1}
                    style={{ cursor: clickable ? 'pointer' : 'default' }}
                    onClick={clickable ? () => onSelect(entry) : undefined}
                  />
                );
              })}
            </Pie>
            <Tooltip
              contentStyle={TOOLTIP_STYLE}
              formatter={(value, name, props) => [`${value} item (${props?.payload?.pct ?? 0}%)`, name]}
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-bold text-slate-800">{centerValue}%</span>
          <span className="text-[10px] font-medium uppercase tracking-wide text-slate-400">Sesuai</span>
        </div>
      </div>
      <ul className="w-full max-w-sm space-y-2">
        {items.map((entry) => {
          const clickable = selectable && Number(entry.value) > 0;
          const k = entry.key || entry.label;
          return (
            <li key={k}>
              <button
                type="button"
                disabled={!clickable}
                onClick={() => clickable && onSelect(entry)}
                className={clsx(
                  'flex w-full items-center justify-between gap-3 rounded-md bg-slate-50 px-2.5 py-1.5 text-left text-xs transition',
                  clickable ? 'hover:bg-slate-100' : 'cursor-default',
                  activeStatus === entry.key && 'bg-slate-100 ring-1 ring-slate-300'
                )}
              >
                <span className="flex min-w-0 items-center gap-2 text-slate-600">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: entry.color }} />
                  <span className="truncate font-medium">{entry.label}</span>
                </span>
                <span className="shrink-0 text-slate-500">
                  <span className="font-bold text-slate-700">{entry.pct}%</span>
                  <span className="ml-1 text-[10px] text-slate-400">({entry.value})</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function LevelPill({ level }) {
  const color = RISK_LEVEL_COLORS[level] || '#94a3b8';
  return (
    <span
      className="inline-flex w-fit rounded-full px-2 py-0.5 text-[10px] font-bold text-white"
      style={{ backgroundColor: color }}
    >
      {level}
    </span>
  );
}

function ScoreCell({ likelihood, impact, score, level }) {
  if (score === null || score === undefined) return <span className="text-xs text-slate-400">-</span>;
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs text-slate-500">
        {likelihood} × {impact} = <b className="text-slate-700">{score}</b>
      </span>
      <LevelPill level={level} />
    </div>
  );
}

function EventNameCell({ eventCode, eventName }) {
  return (
    <div className="space-y-0.5">
      <p className="text-[11px] font-semibold text-primary-700">{eventCode || '-'}</p>
      <p className="text-xs font-medium leading-snug text-slate-700">{eventName}</p>
    </div>
  );
}

function TextList({ items, empty = '-' }) {
  if (!items || !items.length) return <span className="text-xs text-slate-400">{empty}</span>;
  return (
    <ul className="space-y-0.5 text-xs text-slate-600">
      {items.map((text, i) => (
        <li key={`${text}-${i}`} className="flex gap-1.5">
          <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-slate-400" />
          <span>{text}</span>
        </li>
      ))}
    </ul>
  );
}

function EventDetailTable({ detail, state, onClose }) {
  const toast = useToast();
  const isStatus = detail.mode === 'status';
  const isInherent = detail.mode === 'inherent';
  const [exporting, setExporting] = useState(false);
  const title = isStatus
    ? `Detail Status Tindak Lanjut — ${detail.label}`
    : `Detail ${isInherent ? 'Inherent Risk' : 'After Mitigation'} — ${detail.level}`;
  const description = isStatus
    ? `${state.total} item mitigasi berstatus ${detail.label}.`
    : `${state.total} risk event ${isInherent ? 'belum after mitigation' : 'sudah after mitigation'} pada level ${detail.level}.`;

  const handleExport = async () => {
    try {
      setExporting(true);
      const params = isStatus
        ? { mode: detail.mode, status: detail.status }
        : { mode: detail.mode, level: detail.level };
      const res = await api.get('/export/event-details', { params, responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const a = document.createElement('a');
      a.href = url;
      a.download = isStatus
        ? `Detail-Status-${String(detail.status || 'Tindak-Lanjut').replace(/[^a-zA-Z0-9_-]+/g, '-')}.xlsx`
        : `${isInherent ? 'Detail-Inherent-Risk' : 'Detail-After-Mitigation'}-${detail.level}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      toast?.success('Export detail berhasil diunduh');
    } catch (err) {
      toast?.error('Gagal export detail risk event');
    } finally {
      setExporting(false);
    }
  };

  return (
    <Card className="overflow-hidden xl:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-800">{title}</h3>
          <p className="mt-0.5 text-xs text-slate-400">{description}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="btn-primary btn-sm"
            onClick={handleExport}
            disabled={exporting || state.loading || !state.rows.length}
          >
            {exporting ? 'Mengexport...' : 'Export Excel'}
          </button>
          <button type="button" className="btn-secondary btn-sm" onClick={onClose}>
            Tutup
          </button>
        </div>
      </div>
      {state.loading ? (
        <div className="p-5">
          <Spinner />
        </div>
      ) : state.error ? (
        <div className="p-5 text-xs text-rose-600">{state.error}</div>
      ) : !state.rows.length ? (
        <div className="p-5">
          <EmptyState
            title={isStatus ? 'Tidak ada item tindak lanjut' : 'Tidak ada risk event'}
            description={
              isStatus
                ? `Tidak ada item mitigasi dengan status ${detail.label}.`
                : `Tidak ada event pada level ${detail.level}.`
            }
          />
        </div>
      ) : isStatus ? (
        <div className="overflow-x-auto">
          <table className="table-base min-w-[1400px]">
            <thead>
              <tr>
                <th className="whitespace-nowrap">Risk Category</th>
                <th className="w-[110px] whitespace-nowrap">Kode Risk Event</th>
                <th className="w-[220px]">Risk Event</th>
                <th className="w-[130px] whitespace-nowrap">Inherent</th>
                <th className="w-[130px] whitespace-nowrap">Residual Risk</th>
                <th className="min-w-[220px]">Risk Treatment</th>
                <th className="w-[130px] whitespace-nowrap">Risk After Mitigasi</th>
                <th className="min-w-[320px]">Tindak Lanjut</th>
                <th className="w-[160px] whitespace-nowrap">Status</th>
              </tr>
            </thead>
            <tbody>
              {state.rows.map((row, i) => (
                <tr key={`${row.register_id}-${row.event_code}-${row.item_id ?? i}`}>
                  <td className="max-w-[160px] whitespace-normal align-top text-xs text-slate-600">{row.category_name}</td>
                  <td className="align-top text-[11px] font-semibold text-primary-700">{row.event_code || '-'}</td>
                  <td className="whitespace-normal align-top text-xs font-medium text-slate-700">{row.event_name}</td>
                  <td className="align-top">
                    <ScoreCell {...row.inherent} />
                  </td>
                  <td className="align-top">
                    <ScoreCell {...row.residual} />
                  </td>
                  <td className="whitespace-normal align-top text-xs leading-relaxed text-slate-600">{row.risk_treatment || '-'}</td>
                  <td className="align-top">
                    <ScoreCell {...(row.after || {})} />
                  </td>
                  <td className="min-w-[320px] whitespace-normal align-top text-xs leading-relaxed text-slate-600">
                    {row.instruction && (
                      <p>
                        <span className="font-semibold text-slate-400">Instruksi:</span> {row.instruction}
                      </p>
                    )}
                    {row.realization && (
                      <p className="mt-0.5">
                        <span className="font-semibold text-slate-400">Realisasi:</span> {row.realization}
                      </p>
                    )}
                    {row.mr_note && <p className="mt-0.5 text-slate-400">Catatan MR: {row.mr_note}</p>}
                    {!row.instruction && !row.realization && !row.mr_note && '-'}
                  </td>
                  <td className="align-top">
                    <span
                      className={clsx(
                        'inline-flex rounded-md border px-2 py-1 text-[11px] font-semibold leading-tight whitespace-normal',
                        FOLLOW_UP_STATUS_STYLE[row.status] || FOLLOW_UP_STATUS_STYLE.BELUM_DITANGGAPI_MR
                      )}
                    >
                      {row.status_label || 'Belum Ditanggapi oleh MR'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="table-base min-w-[960px]">
            <thead>
              <tr>
                <th>Risk Category</th>
                <th>Kode Risk Event</th>
                <th>Risk Cause</th>
                {isInherent ? (
                  <>
                    <th>Inherent Risk</th>
                    <th>Existing Control</th>
                    <th>Residual Risk</th>
                  </>
                ) : (
                  <>
                    <th>Risk Treatment</th>
                    <th>Risk After Mitigasi</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {state.rows.map((row) => (
                <tr key={row.event_code + row.event_name + row.register_id}>
                  <td className="align-top text-xs text-slate-600">{row.category_name}</td>
                  <td className="align-top">
                    <EventNameCell eventCode={row.event_code} eventName={row.event_name} />
                  </td>
                  <td className="align-top">
                    <TextList items={row.causes} />
                  </td>
                  {isInherent ? (
                    <>
                      <td className="align-top">
                        <ScoreCell {...row.inherent} />
                      </td>
                      <td className="align-top text-xs text-slate-600">
                        <p className="font-medium text-slate-700">
                          {row.control.present === 'ADA' ? 'Ada' : 'Tidak Ada'}
                        </p>
                        <p>{row.control.adequacy === 'MEMADAI' ? 'Memadai' : 'Belum Memadai'}</p>
                        <p className="text-slate-400">Dijalankan {row.control.implementation ?? 0}%</p>
                        {row.control.notes && (
                          <p className="mt-1 whitespace-pre-wrap text-slate-500">{row.control.notes}</p>
                        )}
                      </td>
                      <td className="align-top">
                        <ScoreCell {...row.residual} />
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="align-top">
                        <TextList items={row.risk_treatment} />
                      </td>
                      <td className="align-top">
                        <ScoreCell {...(row.after || {})} />
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailState, setDetailState] = useState({ loading: false, rows: [], total: 0, error: null });

  const loadDashboard = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.get('/dashboard');
      setData(res.data.data);
      setLastUpdated(Date.now());
    } catch {
      if (!silent) setData(null);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useAutoRefresh(() => loadDashboard({ silent: true }));

  const loadDetail = useCallback(
    async ({ silent = false } = {}) => {
      if (!detail) {
        setDetailState({ loading: false, rows: [], total: 0, error: null });
        return;
      }
      if (!silent) setDetailState({ loading: true, rows: [], total: 0, error: null });
      try {
        const res = await api.get('/dashboard/events', {
          params: { mode: detail.mode, level: detail.level, status: detail.status },
        });
        const d = res.data.data || { data: [], total: 0 };
        setDetailState({ loading: false, rows: d.data || [], total: d.total || 0, error: null });
      } catch {
        if (!silent) setDetailState({ loading: false, rows: [], total: 0, error: 'Gagal memuat detail risk event.' });
      }
    },
    [detail]
  );

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  useAutoRefresh(() => loadDetail({ silent: true }), { enabled: !!detail });

  const selectStatus = (item) => {
    if (!item) return;
    setDetail((cur) =>
      cur && cur.mode === 'status' && cur.status === item.key ? null : { mode: 'status', status: item.key, label: item.label }
    );
  };

  if (loading) return <Spinner />;
  if (!data) return <EmptyState title="Gagal memuat dashboard" />;

  const c = data.cards;
  const ch = data.charts;
  const totalRisk = Number(c.total_risk) || 0;
  const progress = data.mitigation_progress || {};
  const statusBreakdown = progress.status_breakdown || [];
  const sesuaiPct = Math.min(100, Math.max(0, Number(progress.sesuai_pct) || 0));
  const today = new Date().toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard Risiko"
        subtitle={`Ringkasan risiko${user?.branch_name ? ` — ${user.branch_name}` : ''}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <AutoRefreshBadge lastUpdated={lastUpdated} />
            <span className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-500 shadow-sm">
              {today}
            </span>
          </div>
        }
      />

      <section>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          {KPI_CARDS.map((card) => (
            <div
              key={card.key}
              className="relative overflow-hidden rounded-xl border border-slate-200 bg-white p-4 shadow-card transition duration-200 hover:-translate-y-0.5 hover:shadow-lg"
            >
              <span className={`absolute inset-x-0 top-0 h-1 ${card.bar}`} />
              <div className={`mb-3 inline-flex h-9 w-9 items-center justify-center rounded-lg ${card.bg} ${card.text}`}>
                <Icon name={card.icon} />
              </div>
              <p className="text-2xl font-bold tracking-tight text-slate-800">{c[card.key] ?? 0}</p>
              <p className="mt-0.5 text-xs font-semibold text-slate-600">{card.label}</p>
              <p className="mt-1 text-[11px] leading-snug text-slate-400">{card.description}</p>
            </div>
          ))}
        </div>
      </section>

      <section>
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-800">Status Tindak Lanjut</h2>
            <p className="mt-0.5 text-xs text-slate-500">Posisi register berdasarkan tahapan workflow.</p>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-500">
            {totalRisk} total register
          </span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {WORKFLOW_CARDS.map((card) => (
            <div
              key={card.key}
              className="relative overflow-hidden rounded-xl border border-slate-200 bg-white p-4 shadow-card transition duration-200 hover:-translate-y-0.5 hover:shadow-lg"
            >
              <span className={`absolute inset-y-0 left-0 w-1 ${card.bar}`} />
              <div className="flex items-start justify-between gap-3">
                <span className={`flex h-10 w-10 items-center justify-center rounded-lg ${card.bg} ${card.text}`}>
                  <Icon name={card.icon} />
                </span>
                <p className="text-2xl font-bold tracking-tight text-slate-800">{c[card.key] ?? 0}</p>
              </div>
              <p className="mt-3 text-sm font-semibold text-slate-700">{card.label}</p>
              <p className="mt-0.5 text-[11px] leading-snug text-slate-400">{card.description}</p>
            </div>
          ))}
        </div>
      </section>

      <section>
        <div className="mb-3">
          <h2 className="text-sm font-bold text-slate-800">Analitik Risiko</h2>
          <p className="mt-0.5 text-xs text-slate-500">Distribusi risiko berdasarkan kategori, branch, level, status, dan tahun.</p>
        </div>

        <div className="grid gap-4 xl:grid-cols-2">
          <ChartCard title="Risk by Category" description="Jumlah register per kategori risiko" empty={!ch.by_category.length}>
            <ResponsiveContainer>
              <BarChart data={ch.by_category} layout="vertical" margin={{ left: 8, right: 24 }}>
                <defs>
                  <linearGradient id="categoryBar" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#60a5fa" />
                    <stop offset="100%" stopColor="#1d4ed8" />
                  </linearGradient>
                </defs>
                <CartesianGrid horizontal={false} stroke="#e2e8f0" strokeDasharray="4 4" />
                <XAxis type="number" allowDecimals={false} axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={130}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: '#475569' }}
                />
                <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: '#f8fafc' }} />
                <Bar dataKey="value" fill="url(#categoryBar)" radius={[0, 8, 8, 0]} barSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard title="Risk by Branch" description="Jumlah register per branch" empty={!ch.by_branch.length}>
            <ResponsiveContainer>
              <BarChart data={ch.by_branch} margin={{ left: -16, right: 16 }}>
                <defs>
                  <linearGradient id="branchBar" x1="0" y1="1" x2="0" y2="0">
                    <stop offset="0%" stopColor="#93c5fd" />
                    <stop offset="100%" stopColor="#2563eb" />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="#e2e8f0" strokeDasharray="4 4" />
                <XAxis
                  dataKey="label"
                  interval={0}
                  angle={-25}
                  textAnchor="end"
                  height={72}
                  tick={{ fontSize: 10, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: '#f8fafc' }} />
                <Bar dataKey="value" fill="url(#branchBar)" radius={[8, 8, 0, 0]} barSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard
            title="Status Tindak Lanjut Mitigasi"
            description="Persentase item mitigasi berdasarkan status tindak lanjut · Tengah: % item sesuai"
            className="xl:col-span-2"
            empty={false}
          >
            <div className="h-full px-1 pb-1 pt-1">
              <FollowUpStatusDonut
                items={statusBreakdown}
                centerValue={sesuaiPct}
                activeStatus={detail && detail.mode === 'status' ? detail.status : null}
                onSelect={selectStatus}
              />
            </div>
          </ChartCard>

          {detail && <EventDetailTable detail={detail} state={detailState} onClose={() => setDetail(null)} />}

          <ChartCard title="Risk per Year" description="Tren jumlah register per tahun" className="xl:col-span-2" empty={!ch.by_year.length}>
            <ResponsiveContainer>
              <AreaChart data={ch.by_year} margin={{ left: -16, right: 20, top: 8 }}>
                <defs>
                  <linearGradient id="yearArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#3b82f6" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="#3b82f6" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="#e2e8f0" strokeDasharray="4 4" />
                <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ stroke: '#bfdbfe', strokeWidth: 2 }} />
                <Area
                  type="monotone"
                  dataKey="value"
                  stroke="#1d4ed8"
                  strokeWidth={3}
                  fill="url(#yearArea)"
                  dot={{ r: 4, fill: '#1d4ed8', strokeWidth: 2, stroke: '#fff' }}
                  activeDot={{ r: 6, fill: '#1d4ed8', strokeWidth: 2, stroke: '#fff' }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </ChartCard>
        </div>
      </section>
    </div>
  );
}
